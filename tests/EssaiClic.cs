// Exercice bout en bout avec une version de test locale non publiée.
// Rien n’est installé dans Brave et la clé de test éphémère ne signe que le paquet en mémoire.
using System;
using System.IO;
using System.Linq;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Collections.Generic;
internal static class EssaiClic{
    static byte[] Build(string path,RSACryptoServiceProvider signer){
        var files=Paquet.Files.ToDictionary(k=>k,k=>File.ReadAllBytes(Path.Combine(path,k)));
        files.Add(Paquet.Signature,signer.SignData(Paquet.Listing(files),"SHA256"));
        using(var m=new MemoryStream()){
            using(var zip=new ZipArchive(m,ZipArchiveMode.Create,true)){
                foreach(var f in files)using(var s=zip.CreateEntry(f.Key).Open())s.Write(f.Value,0,f.Value.Length);
            }
            return m.ToArray();
        }
    }
    public static int Main(string[] args){
        var root=Path.GetFullPath(args[0]);
        Paquet.Check(Path.GetFileName(root).StartsWith("essai-clic-")&&
            String.Equals(Path.GetDirectoryName(root),Path.GetFullPath(@"tests\tmp"),StringComparison.OrdinalIgnoreCase),"Réservé aux essais.");
        var copy=Path.Combine(root,"copie");
        Directory.CreateDirectory(copy);
        var home=Path.Combine(root,"test");
        Directory.CreateDirectory(home);
        foreach(var f in Paquet.Files){
            var dest=Path.Combine(copy,f);
            if(File.Exists(dest))continue;
            var bytes=File.ReadAllBytes(Path.Combine("extension",f));
            if(f=="manifest.json"){
                var previous=Paquet.Decode(bytes);
                previous["version"]="1.4.2";
                previous["permissions"]=new[]{"storage"};
                bytes=Paquet.Utf8.GetBytes(Paquet.Json.Serialize(previous));
            }
            File.WriteAllBytes(dest,bytes);
        }
        using(var rsa=new RSACryptoServiceProvider(2048,new CspParameters(24){Flags=CspProviderFlags.CreateEphemeralKey})){
            byte[] raw=Build("extension",rsa);
            var action=Assistant.ParseAction(args[1],new String('a',32),Console.OpenStandardInput());
            var reply=Assistant.ProcessUpdate(copy,Path.Combine(root,"absent.zip"),home,action=="apply",()=>raw,rsa.ToXmlString(false));
            var bytes=Paquet.Utf8.GetBytes(Paquet.Json.Serialize(reply));
            using(var w=new BinaryWriter(Console.OpenStandardOutput())){w.Write(bytes.Length);w.Write(bytes);}
        }
        return 0;
    }
}
