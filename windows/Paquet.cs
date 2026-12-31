// .NET Framework 4.8, sans dépendance externe.
using System;
using System.IO;
using System.IO.Compression;
using System.Collections.Generic;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Web.Script.Serialization;

internal static class Paquet {
    internal const string Name="Strate 3D pour MakerWorld";
    internal const string Site="https://strate.example.invalid";
    internal const string Archive="strate-makerworld.zip";
    internal const string Signature="signature.strate";
    internal const int Limit=1500000;
    internal static readonly string[] Files={
        "bambu.js","batch.js","extract.js","maker.js","popup.css","popup.html","popup.js","profile.js",
        "queue.js","receiver.js","scroll.js","tasks.js","worker.js","README.md","maj-popup.js","maj.js","manifest.json"
    };
    internal static readonly UTF8Encoding Utf8=new UTF8Encoding(false,true);
    internal static readonly JavaScriptSerializer Json=new JavaScriptSerializer{MaxJsonLength=65536, RecursionLimit=24};
    internal static void Check(bool ok,string msg){if(!ok)throw new InvalidDataException(msg);}
    internal static string Digest(byte[] bytes){
        using(var h=SHA256.Create())return BitConverter.ToString(h.ComputeHash(bytes)).Replace("-","");
    }
    internal static string Id(string path){
        var hash=Digest(Encoding.Unicode.GetBytes(Char.ToUpperInvariant(path[0])+path.Substring(1)));
        return new String(hash.Take(32).Select(c=>(char)('a'+Convert.ToInt32(c.ToString(),16))).ToArray());
    }
    internal static Version VersionOf(string text){
        Check(Regex.IsMatch(text??"", @"\A(0|[1-9][0-9]{0,4})(\.(0|[1-9][0-9]{0,4})){2}\z"),"Numéro de version invalide.");
        var v=new Version(text);
        Check(v.Major<=65535&&v.Minor<=65535&&v.Build<=65535,"Numéro hors limites.");
        return v;
    }
    internal static Dictionary<string,object> Decode(byte[] b){
        return Json.Deserialize<Dictionary<string,object>>(Utf8.GetString(b).TrimStart('\uFEFF'));
    }
    internal static Version Manifest(byte[] b,bool strict){
        var m=Decode(b);
        Check(m!=null&&m.ContainsKey("version"),"Version du manifeste manquante.");
        var version=VersionOf(m["version"] as string);
        // La 1.4.2 doit rester vérifiable comme installation et comme archive précédente.
        string permissions=version>=new Version(1,5,0)?"[\"storage\",\"alarms\"]":"[\"storage\"]";
        Check((string)m["name"]==Name&&Object.Equals(m["manifest_version"],3)&&
            !m.ContainsKey("key")&&!m.ContainsKey("update_url")&&
            Json.Serialize(m["background"])=="{\"service_worker\":\"worker.js\"}"&&
            Json.Serialize(m["permissions"])==permissions&&Json.Serialize(m["host_permissions"])==
            "[\"https://makerworld.com/*\",\"https://www.makerworld.com/*\",\""+Site+"/*\"]","Ce dossier ne correspond pas à Strate 3D.");
        if(strict||version>=new Version(1,4,2)){
            string[] keys={"manifest_version","name","description","version","minimum_chrome_version","permissions","optional_permissions","host_permissions","action","background","content_scripts"};
            Check(m.Count==keys.Length&&keys.All(k=>m.ContainsKey(k))&&Json.Serialize(m["optional_permissions"])=="[\"nativeMessaging\"]"&&
                Json.Serialize(m["action"])=="{\"default_title\":\"Strate 3D pour MakerWorld\",\"default_popup\":\"popup.html\"}"&&
                Json.Serialize(m["content_scripts"])==
                "[{\"matches\":[\"https://makerworld.com/*\",\"https://www.makerworld.com/*\"],\"js\":[\"extract.js\",\"scroll.js\",\"profile.js\",\"maker.js\",\"bambu.js\",\"tasks.js\"],\"run_at\":\"document_idle\"},"+
                "{\"matches\":[\""+Site+"/*\"],\"js\":[\"receiver.js\"],\"run_at\":\"document_start\"}]",
                "Autorisations ou contenu du manifeste modifiés. Vérifie la version manuellement.");
        }
        return version;
    }
    internal static byte[] Read(Stream src,int limit){
        using(var temp=new MemoryStream()){
            var buf=new byte[16384];int n;
            while((n=src.Read(buf,0,buf.Length))>0){
                Check(temp.Length+n<=limit,"Paquet trop volumineux.");
                temp.Write(buf,0,n);
            }
            return temp.ToArray();
        }
    }
    internal static void NoLink(string path){
        try{Check((File.GetAttributes(path)&FileAttributes.ReparsePoint)==0,"Lien de fichier non autorisé.");}
        catch(FileNotFoundException){} catch(DirectoryNotFoundException){}
    }
    internal static byte[] FileBytes(string path,int n){
        NoLink(path);
        using(var input=File.OpenRead(path))return Read(input,n);
    }
    internal static void Replace(string path,byte[] content){
        NoLink(path);
        var tmp=path+".tmp-"+Guid.NewGuid().ToString("N");
        try {
            File.WriteAllBytes(tmp,content);
            if(File.Exists(path))File.Replace(tmp,path,null);else File.Move(tmp,path);
        }finally{if(File.Exists(tmp))File.Delete(tmp);}
    }
    internal static byte[] Listing(Dictionary<string,byte[]> data){
        var sb=new StringBuilder("Strate3D-MakerWorld/1\n");
        foreach(string name in Files)sb.Append(name).Append(' ').Append(Digest(data[name])).Append('\n');
        return Utf8.GetBytes(sb.ToString());
    }
    internal static Dictionary<string,byte[]> Validate(byte[] raw,string pub){
        var data=new Dictionary<string,byte[]>(StringComparer.Ordinal);
        Check(raw.Length<=Limit,"Archive trop grande.");
        using(var zip=new ZipArchive(new MemoryStream(raw),ZipArchiveMode.Read)){
            Check(zip.Entries.Count==Files.Length+1,"Nombre de fichiers inattendu.");
            long total=0;
            foreach(var entry in zip.Entries){
                string name=entry.FullName;
                Check((Files.Contains(name)||name==Signature)&&!data.ContainsKey(name)&&
                    entry.Length>0&&entry.Length<=524288&&(total+=entry.Length)<=Limit,"Fichier imprévu ou dupliqué.");
                using(var s=entry.Open())data.Add(name,Read(s,(int)entry.Length));
            }
        }
        using(var rsa=new RSACryptoServiceProvider(new CspParameters(24){Flags=CspProviderFlags.CreateEphemeralKey})){
            rsa.FromXmlString(pub);
            Check(rsa.PublicOnly&&rsa.KeySize>=2048&&rsa.VerifyData(Listing(data),"SHA256",data[Signature]),"Signature du paquet invalide.");
        }
        Manifest(data["manifest.json"],true);
        return data;
    }
}
