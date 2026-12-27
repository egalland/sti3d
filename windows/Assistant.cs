// Assistant de mise à jour à la demande. Aucune écoute réseau ou tâche de fond.
using System;
using System.IO;
using System.Net;
using System.Text;
using System.Linq;
using System.Collections.Generic;
using Microsoft.Win32;

internal static class Assistant {
    const string Prefix="fr.strate3d.maj_";
    const string RegistryRoot=@"Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\";
    // Brave sous Windows recherche également les hôtes dans la clé commune de Chromium.
    const string SharedRoot=@"Software\Google\Chrome\NativeMessagingHosts\";
    static readonly string Home=AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
    internal static readonly string Root=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"Strate3D","MisesAJour");
    static string Pub { get { return ReadKey(); } }
    static string ReadKey(){
        using(var s=typeof(Assistant).Assembly.GetManifestResourceStream("verification.xml"))
            return Paquet.Utf8.GetString(Paquet.Read(s,4096));
    }
    static string Describe(Exception e){
        if(e is InvalidDataException)return e.Message;
        if(e is IOException||e is UnauthorizedAccessException)return "Dossier indisponible ou occupé. Réessaie dans un instant.";
        return "Contrôle impossible. Conserve la version actuelle et vérifie l’assistant Windows.";
    }
    static string Text(string file){return Paquet.Utf8.GetString(Paquet.FileBytes(file,4096));}
    static void SafePath(string path){
        Paquet.Check(Path.IsPathRooted(path)&&!path.StartsWith(@"\\")&&Path.GetFullPath(path).TrimEnd('\\')==path,"Chemin local invalide.");
        for(var p=new DirectoryInfo(path);p!=null;p=p.Parent)Paquet.NoLink(p.FullName);
    }
    internal static Version Installed(string path){
        SafePath(path);
        Paquet.Check(Directory.Exists(path)&&File.Exists(Path.Combine(path,"worker.js"))&&File.Exists(Path.Combine(path,"popup.html")),
            "Sélectionne le dossier de Strate 3D pour MakerWorld.");
        foreach(string name in Paquet.Files)Paquet.NoLink(Path.Combine(path,name));
        return Paquet.Manifest(Paquet.FileBytes(Path.Combine(path,"manifest.json"),65536),false);
    }
    static byte[] Download(){
        var url=Paquet.Site+"/extensions/"+Paquet.Archive;
        var req=(HttpWebRequest)WebRequest.Create(url);
        req.Method="GET";
        req.AllowAutoRedirect=false;
        req.UseDefaultCredentials=false;
        req.Timeout=req.ReadWriteTimeout=6500;
        req.Headers[HttpRequestHeader.CacheControl]="no-cache";
        req.UserAgent="Strate3D-MiseAJour/1";
        using(var res=(HttpWebResponse)req.GetResponse()){
            Paquet.Check(res.StatusCode==HttpStatusCode.OK&&res.ContentLength<=Paquet.Limit,"Réponse du site indisponible.");
            using(var src=res.GetResponseStream())return Paquet.Read(src,Paquet.Limit);
        }
    }
    internal sealed class Release {
        internal readonly Dictionary<string,byte[]> Files;
        internal readonly Version Version;
        internal Release(byte[] raw,string key){
            Files=Paquet.Validate(raw,key);
            Version=Paquet.Manifest(Files["manifest.json"],true);
        }
    }
    internal static void Apply(string path,string backup,Release update){
        Version old=Installed(path);
        Paquet.Check(update.Version>old,"La version installée est déjà à jour ou plus récente.");
        SafePath(backup);
        Paquet.Check(!Directory.Exists(backup),"La sauvegarde existe déjà.");
        Directory.CreateDirectory(backup);
        foreach(var name in Paquet.Files){
            string target=Path.Combine(path,name);
            if(File.Exists(target))File.Copy(target,Path.Combine(backup,name),false);
        }
        var written=new Stack<string>();
        try{
            foreach(var name in Paquet.Files){
                Paquet.Replace(Path.Combine(path,name),update.Files[name]);
                written.Push(name);
            }
            Paquet.Check(Installed(path)==update.Version&&Paquet.Files.All(n=>Paquet.FileBytes(Path.Combine(path,n),524288).SequenceEqual(update.Files[n])),
                "Contrôle des fichiers impossible.");
        }catch{
            bool restored=true;
            foreach(string name in written){
                string saved=Path.Combine(backup,name),target=Path.Combine(path,name);
                try{
                    if(File.Exists(saved))Paquet.Replace(target,File.ReadAllBytes(saved));
                    else File.Delete(target);
                }catch{restored=false;}
            }
            Paquet.Check(restored,"Restauration incomplète. Les originaux sont dans Sauvegardes.");
            throw;
        }
    }
    static string Backup(string home,Version before){
        return Path.Combine(home,"Sauvegardes",before+"-"+DateTime.UtcNow.ToString("yyyyMMdd-HHmmssfff")+"-"+Guid.NewGuid().ToString("N").Substring(0,6));
    }
    internal static object ProcessUpdate(string path,string local,string home,bool apply,Func<byte[]> download,string pub){
        SafePath(home);
        string file=Path.Combine(home,"verrou");
        Paquet.NoLink(file);
        using(File.Open(file,FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None)){
            var current=Installed(path);
            Release best=null;
            if(File.Exists(local))best=new Release(Paquet.FileBytes(local,Paquet.Limit),pub);
            bool online=false;
            byte[] server=null;
            try{server=download();}catch(WebException){} catch(IOException){}
            if(server!=null){
                var web=new Release(server,pub);
                if(best==null||web.Version>best.Version)best=web;
                else if(web.Version==best.Version)Paquet.Check(Paquet.Listing(web.Files).SequenceEqual(Paquet.Listing(best.Files)),
                    "Deux paquets différents portent le même numéro. Installation annulée.");
                online=true;
            }
            var latest=(best!=null&&best.Version>current)?best.Version:current;
            if(apply&&latest>current){
                Apply(path,Backup(home,current),best);
                current=Installed(path);
            }
            return new {ok=true,version=current.ToString(),latest=latest.ToString(),online=online};
        }
    }
    static string InstallRoot(string folder){
        string home=Path.Combine(Root,Paquet.Id(folder));
        SafePath(home);
        return home;
    }
    static void Setup(string folder,bool remove){
        folder=Path.GetFullPath(folder).TrimEnd('\\');
        string id=Paquet.Id(folder),home=InstallRoot(folder);
        string name=Prefix+id,config=Path.Combine(home,"hote.json"),exe=Path.Combine(home,"StrateMaj.exe");
        string[] keys={RegistryRoot+name,SharedRoot+name};
        foreach(var key in keys){
            object old=Registry.GetValue(@"HKEY_CURRENT_USER\"+key,"",null);
            Paquet.Check(old==null||String.Equals(old as string,config,StringComparison.OrdinalIgnoreCase),"Un autre assistant utilise ce nom.");
        }
        if(remove){
            foreach(var key in keys){
                if(String.Equals(Registry.GetValue(@"HKEY_CURRENT_USER\"+key,"",null) as string,config,StringComparison.OrdinalIgnoreCase))
                    Registry.CurrentUser.DeleteSubKey(key,false);
            }
            Console.WriteLine("Assistant délié. Les fichiers, réglages et sauvegardes sont conservés.");
            return;
        }
        var prior=Installed(folder);
        string local=Path.GetFullPath(Path.Combine(Home,"..","release",Paquet.Archive));
        SafePath(Path.GetDirectoryName(local));
        var release=new Release(Paquet.FileBytes(local,Paquet.Limit),Pub);
        Paquet.Check(prior<=release.Version,"Une version plus récente est déjà installée.");
        Directory.CreateDirectory(home);
        var host=new {name=name,description="Mises à jour de Strate 3D",path=exe,type="stdio",allowed_origins=new[]{"chrome-extension://"+id+"/"}};
        var lockPath=Path.Combine(home,"verrou");
        Paquet.NoLink(lockPath);
        using(File.Open(lockPath,FileMode.OpenOrCreate,FileAccess.ReadWrite,FileShare.None)){
            Paquet.Replace(exe,File.ReadAllBytes(typeof(Assistant).Assembly.Location));
            Paquet.Replace(config,Paquet.Utf8.GetBytes(Paquet.Json.Serialize(host)));
            Paquet.Replace(Path.Combine(home,"dossier.txt"),Paquet.Utf8.GetBytes(folder));
            Paquet.Replace(Path.Combine(home,"publication.txt"),Paquet.Utf8.GetBytes(local));
            if(prior<release.Version)Apply(folder,Backup(home,prior),release);
            Paquet.Check(Paquet.Files.All(n=>Paquet.FileBytes(Path.Combine(folder,n),524288).SequenceEqual(release.Files[n])),"Le contenu installé ne correspond pas au paquet.");
            foreach(var key in keys){
                using(var k=Registry.CurrentUser.CreateSubKey(key))k.SetValue("",config,RegistryValueKind.String);
                Paquet.Check((string)Registry.GetValue(@"HKEY_CURRENT_USER\"+key,"",null)==config,"Hôte non enregistré.");
            }
        }
        Console.WriteLine("Strate 3D "+release.Version+" installée et contrôlée · "+folder);
    }
    internal static string ParseAction(string origin,string expected,Stream stream){
        Paquet.Check(origin=="chrome-extension://"+expected+"/","Extension non reconnue.");
        var reader=new BinaryReader(stream);
        int n=reader.ReadInt32();
        Paquet.Check(n>0&&n<=256,"Message invalide.");
        byte[] raw=reader.ReadBytes(n);
        Paquet.Check(n==raw.Length,"Message tronqué.");
        var msg=Paquet.Decode(raw);
        object v;
        Paquet.Check(msg!=null&&msg.Count==1&&msg.ContainsKey("action"),"Commande inconnue.");
        v=msg["action"];
        Paquet.Check(v is string&&((string)v=="check"||(string)v=="apply"),"Commande inconnue.");
        return (string)v;
    }
    static object Native(string origin){
        string path=Text(Path.Combine(Home,"dossier.txt"));
        Paquet.Check(String.Equals(Home,InstallRoot(path),StringComparison.OrdinalIgnoreCase),"Réactive l’assistant pour ce dossier.");
        string action=ParseAction(origin,Paquet.Id(path),Console.OpenStandardInput());
        string local=Text(Path.Combine(Home,"publication.txt"));
        Paquet.Check(Path.GetFileName(local)==Paquet.Archive,"Chemin de mise à jour non reconnu.");
        SafePath(Path.GetDirectoryName(local));
        return ProcessUpdate(path,local,Home,action=="apply",Download,Pub);
    }
    [STAThread]
    public static int Main(string[] args){
        ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
        if(args.Length>0&&args[0].StartsWith("chrome-extension://",StringComparison.Ordinal)){
            object answer;
            try{answer=Native(args[0]);}catch(Exception e){answer=new{ok=false,error=Describe(e)};}
            byte[] data=Paquet.Utf8.GetBytes(Paquet.Json.Serialize(answer));
            using(var output=new BinaryWriter(Console.OpenStandardOutput())){output.Write(data.Length);output.Write(data);}
            return 0;
        }
        try{
            if(args.Length==1&&args[0]=="--verify"){
                var r=new Release(Paquet.FileBytes(Path.Combine(Home,"..","release",Paquet.Archive),Paquet.Limit),Pub);
                Console.WriteLine("Paquet vérifié · "+r.Version);return 0;
            }
            if(args.Length==1&&args[0]=="--official"){
                var raw=Download();
                Console.WriteLine(new Release(raw,Pub).Version.ToString());
                return 0;
            }
            Paquet.Check(args.Length>=1&&args.Length<=2&&(args[0]=="--install"||args[0]=="--remove"),"Utilise Activer.cmd ou Désactiver.cmd.");
            string folder;
            if(args.Length==2)folder=args[1];
            else{
                using(var dialog=new System.Windows.Forms.FolderBrowserDialog()){
                    dialog.Description="Choisis le dossier de l’extension Strate 3D déjà chargée dans Brave, celui qui contient manifest.json.";
                    dialog.ShowNewFolderButton=false;
                    if(dialog.ShowDialog()!=System.Windows.Forms.DialogResult.OK)return 0;
                    folder=dialog.SelectedPath;
                }
            }
            Setup(folder,args[0]=="--remove");
            return 0;
        }catch(Exception e){Console.Error.WriteLine(Describe(e));return 1;}
    }
}
