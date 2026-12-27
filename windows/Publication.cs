// Seul l’outil de préparation local peut signer une version. Jamais distribué avec l’hôte.
using System;
using System.IO;
using System.IO.Compression;
using System.Collections.Generic;
using System.Security.Cryptography;
using System.Linq;
using System.Text;

internal static class Publication {
    public static int Main(string[] args){
        try{
            string root=Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory,".."));
            string src=Path.Combine(root,"extension"), outdir=Path.Combine(root,"release");
            var list=Directory.GetFiles(src).Select(p=>Path.GetFileName(p)).ToArray();
            Paquet.Check(list.Length==Paquet.Files.Length && list.All(f=>Paquet.Files.Contains(f)),"Jeu de fichiers différent.");
            var files=Paquet.Files.ToDictionary(k=>k,k=>Paquet.FileBytes(Path.Combine(src,k),524288));
            var version=Paquet.Manifest(files["manifest.json"],true);
            string keyPath=Path.Combine(root,"windows","verification.xml");
            var opts=new CspParameters(24){KeyContainerName="Strate3D.Local."+Paquet.Digest(Paquet.Utf8.GetBytes(Paquet.Site)),
                Flags=CspProviderFlags.UseNonExportableKey|CspProviderFlags.NoPrompt};
            if(File.Exists(keyPath))opts.Flags=CspProviderFlags.UseExistingKey|CspProviderFlags.NoPrompt;
            using(var signer=new RSACryptoServiceProvider(3072,opts)){
                signer.PersistKeyInCsp=true;
                var pub=signer.ToXmlString(false);
                if(File.Exists(keyPath))Paquet.Check(File.ReadAllText(keyPath)==pub,"Utilise le compte Windows de publication.");
                else File.WriteAllText(keyPath,pub,Paquet.Utf8);
                var signature=signer.SignData(Paquet.Listing(files),"SHA256");
                files.Add(Paquet.Signature,signature);
                Directory.CreateDirectory(outdir);
                var dst=Path.Combine(outdir,Paquet.Archive);
                if(File.Exists(dst)){
                    var old=Paquet.Validate(Paquet.FileBytes(dst,Paquet.Limit),pub);
                    var before=Paquet.Manifest(old["manifest.json"],true);
                    if(before==version&&Paquet.Listing(old).SequenceEqual(Paquet.Listing(files))){
                        Console.WriteLine("Version déjà préparée : "+version); return 0;
                    }
                    Paquet.Check(version>before,"Augmente la version avant de publier des modifications.");
                }
                using(var output=new MemoryStream()){
                    using(var z=new ZipArchive(output,ZipArchiveMode.Create,true)){
                        foreach(var p in files){
                            var file=z.CreateEntry(p.Key,CompressionLevel.Optimal);
                            using(var write=file.Open())write.Write(p.Value,0,p.Value.Length);
                        }
                    }
                    var bytes=output.ToArray();
                    Paquet.Validate(bytes,pub);
                    Paquet.Replace(dst,bytes);
                    Console.WriteLine("Version {0} signée et vérifiée · {1} octets",version,bytes.Length);
                }
            }
            return 0;
        }catch(Exception e){Console.Error.WriteLine(e.Message);return 1;}
    }
}
