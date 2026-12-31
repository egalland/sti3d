using System;
using System.IO;
using System.IO.Compression;
using System.Collections.Generic;
using System.Linq;
using System.Text;
using System.Net;
using System.Security.Cryptography;

internal static class Verifications {
    static int checks=0;
    static void Is(bool ok,string label){
        if(!ok)throw new Exception(label);
        checks++;Console.WriteLine("OK "+label);
    }
    static void Reject(Action a,string label){
        try{a();}catch{Is(true,label);return;}
        throw new Exception("Accepte par erreur : "+label);
    }
    static MemoryStream Frame(string s){
        var b=Paquet.Utf8.GetBytes(s);return new MemoryStream(BitConverter.GetBytes(b.Length).Concat(b).ToArray());
    }
    static byte[] Zip(Dictionary<string,byte[]> files){
        using(var m=new MemoryStream()){
            using(var z=new ZipArchive(m,ZipArchiveMode.Create,true)){
                foreach(var pair in files){
                    using(var s=z.CreateEntry(pair.Key).Open())s.Write(pair.Value,0,pair.Value.Length);
                }
            }
            return m.ToArray();
        }
    }
    static string Read(object data,string prop){return data.GetType().GetProperty(prop).GetValue(data,null).ToString();}
    static Func<byte[]> offline=()=>{throw new WebException();};
    static string Clone(string source,string dest){
        Directory.CreateDirectory(dest);
        foreach(string f in Directory.GetFiles(source))File.Copy(f,Path.Combine(dest,Path.GetFileName(f)));
        return dest;
    }
    static string Snapshot(string folder){
        return String.Join("|",Directory.GetFiles(folder).OrderBy(f=>f).Select(f=>Path.GetFileName(f)+":"+Paquet.Digest(File.ReadAllBytes(f))));
    }
    static byte[] Encode(Dictionary<string,object> m){return Paquet.Utf8.GetBytes(Paquet.Json.Serialize(m));}
    static void CheckPermissions(byte[] current){
        foreach(bool strict in new[]{true,false}){
            var m=Paquet.Decode(current);
            m["version"]="1.5.0";
            Is(Paquet.Manifest(Encode(m),strict)==new Version(1,5,0),"1.5.0 avec storage puis alarms");
            foreach(var wrong in new[]{new[]{"storage"},new[]{"alarms","storage"},new[]{"storage","alarms","tabs"},new[]{"storage","alarms","alarms"}}){
                m["permissions"]=wrong;
                Reject(()=>Paquet.Manifest(Encode(m),strict),"permissions refusées · "+String.Join(", ",wrong));
            }
            m["permissions"]=new[]{"storage","alarms"};
            m["version"]="1.4.2";
            Reject(()=>Paquet.Manifest(Encode(m),strict),"alarms refusée en 1.4.2");
            m["permissions"]=new[]{"storage"};
            Is(Paquet.Manifest(Encode(m),strict)==new Version(1,4,2),"1.4.2 avec storage seul");
            m["optional_permissions"]=new[]{"nativeMessaging","tabs"};
            Reject(()=>Paquet.Manifest(Encode(m),strict),"permission facultative supplémentaire");
            m["optional_permissions"]=new[]{"nativeMessaging"};
            m["optional_host_permissions"]=new[]{"https://atelier.example.invalid/*"};
            Reject(()=>Paquet.Manifest(Encode(m),strict),"hôte facultatif supplémentaire");
        }
    }
    public static int Main(string[] args){
        var root=Path.GetFullPath(args[0]);
        Paquet.Check(Path.GetFileName(root).StartsWith("essai-maj-")&&
            String.Equals(Path.GetDirectoryName(root),Path.GetFullPath(@"tests\tmp"),StringComparison.OrdinalIgnoreCase),"Réservé aux essais.");
        var old=Path.Combine(root,"old");
        Directory.CreateDirectory(old);
        var home=Path.Combine(root,"home");
        Directory.CreateDirectory(home);
        // Build a synthetic previous version and a new package signed only for this process.
        var content=Paquet.Files.ToDictionary(k=>k,k=>File.ReadAllBytes(Path.Combine("extension",k)));
        CheckPermissions(content["manifest.json"]);
        foreach(var file in content){
            if(file.Key=="maj.js"||file.Key=="maj-popup.js")continue;
            var bytes=file.Value;
            if(file.Key=="manifest.json"){
                var previous=Paquet.Decode(bytes);
                previous["version"]="1.3.0";
                previous["permissions"]=new[]{"storage"};
                bytes=Encode(previous);
            }
            File.WriteAllBytes(Path.Combine(old,file.Key),bytes);
        }
        string key;
        using(var signer=new RSACryptoServiceProvider(2048,new CspParameters(24){Flags=CspProviderFlags.CreateEphemeralKey})){
            key=signer.ToXmlString(false);
            content.Add(Paquet.Signature,signer.SignData(Paquet.Listing(content),"SHA256"));
        }
        string path=Path.Combine(root,Paquet.Archive);
        var raw=Zip(content);
        File.WriteAllBytes(path,raw);
        var rel=new Assistant.Release(raw,key);
        var files=new Dictionary<string,byte[]>(rel.Files);
        var unsigned=new Dictionary<string,byte[]>(files);
        unsigned.Remove(Paquet.Signature);
        Reject(()=>Assistant.ProcessUpdate(old,path,home,true,()=>Zip(unsigned),key),"refus du téléchargement non signé");
        var id=Paquet.Id(old);
        string origin="chrome-extension://"+id+"/";
        Is(Assistant.ParseAction(origin,id,Frame("{\"action\":\"check\"}"))=="check","commande locale");
        Reject(()=>Assistant.ParseAction("chrome-extension://autre/",id,Frame("{\"action\":\"apply\"}")),"origine étrangère");
        Reject(()=>Assistant.ParseAction(origin,id,Frame("{\"action\":\"apply\",\"path\":\"x\"}")),"chemin imposé");
        Reject(()=>Assistant.ParseAction(origin,id,Frame("{\"action\":\"write\"}")),"commande étrangère");
        Reject(()=>Assistant.ParseAction(origin,id,new MemoryStream(new byte[]{1,0,0,0})),"trame tronquée");
        files["worker.js"]=Paquet.Utf8.GetBytes("/* modifie */");
        Reject(()=>Paquet.Validate(Zip(files),key),"modification d’un fichier");
        files=new Dictionary<string,byte[]>(rel.Files);
        files.Add("../inattendu",files["popup.js"]);files.Remove("queue.js");
        Reject(()=>Paquet.Validate(Zip(files),key),"chemin inattendu");
        Reject(()=>Paquet.Manifest(Paquet.Utf8.GetBytes(Paquet.Utf8.GetString(files["manifest.json"]).Replace("\"storage\"","\"history\"")),true),"changement d’autorisations");
        var original=Snapshot(old);
        var tab=Assistant.ProcessUpdate(old,path,home,false,offline,key);
        Is(Read(tab,"version")=="1.3.0"&&Read(tab,"latest")==rel.Version.ToString()&&original==Snapshot(old),"la lecture ne modifie aucun fichier");
        string clone=Clone(old,Path.Combine(root,"clone"));
        string rollback=Clone(old,Path.Combine(root,"rollback"));
        Directory.CreateDirectory(Path.Combine(rollback,"maj.js"));
        Reject(()=>Assistant.Apply(rollback,Path.Combine(root,"retour"),rel),"erreur en cours de copie");
        Is(Snapshot(rollback)==original,"restauration de tous les anciens fichiers");
        var result=Assistant.ProcessUpdate(clone,path,home,true,offline,key);
        Is(Read(result,"version")==rel.Version.ToString()&&Read(result,"online")=="False","installation locale hors ligne");
        Is(Paquet.Files.All(f=>rel.Files[f].SequenceEqual(File.ReadAllBytes(Path.Combine(clone,f)))),"17 fichiers identiques");
        var saves=Directory.GetDirectories(Path.Combine(home,"Sauvegardes"));
        Is(saves.Length==1&&Snapshot(saves[0])==original,"sauvegarde complète");
        Assistant.ProcessUpdate(clone,path,home,true,()=>raw,key);
        Is(Directory.GetDirectories(Path.Combine(home,"Sauvegardes")).Length==1,"deuxième clic sans installation");
        Reject(()=>Assistant.Apply(clone,Path.Combine(root,"bis"),rel),"retour à une version égale");
        var fromWeb=Assistant.ProcessUpdate(old,Path.Combine(root,"absent.zip"),home,true,()=>raw,key);
        Is(Read(fromWeb,"version")==rel.Version.ToString()&&Read(fromWeb,"online")=="True","paquet signé depuis le site simulé");
        Console.WriteLine(checks+" contrôles Windows réussis");
        return 0;
    }
}
