// Assistant de déclaration de filament. Aucun accès au réseau ni aux commandes d'impression.
using System;
using System.IO;
using System.Diagnostics;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Automation;
using System.Web.Script.Serialization;
using E=System.Windows.Automation.AutomationElement;
using System.Globalization;
#pragma warning disable 0649 // Modèles de données remplis par JavaScriptSerializer.
class StudioProfile {
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr h, uint msg, IntPtr wp, IntPtr lp);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out int pid);
    static int pid;
    static E main;
    static IEnumerable<E> All(E e) {return e.FindAll(TreeScope.Descendants,Condition.TrueCondition).Cast<E>();}
    static IEnumerable<E> Roots() {return E.RootElement.FindAll(TreeScope.Children,new PropertyCondition(E.ProcessIdProperty,pid)).Cast<E>();}
    static string Name(E e) {return (e.Current.Name??"").Trim();}
    static IntPtr Handle(E e){return new IntPtr(e.Current.NativeWindowHandle);}
    static E One(IEnumerable<E> es) {var arr=es.Take(2).ToArray();return arr.Length==1?arr[0]:null;}
    static E Dialog(){return One(Roots().Concat(All(main).Where(e=>e.Current.ControlType==ControlType.Window)).Where(e=>Name(e)=="Réglage des matériaux AMS").GroupBy(Handle).Select(g=>g.First()));}
    static E Named(E e,string n){return One(All(e).Where(x=>Name(x)==n));}
    static void Press(E e){
        IntPtr h=Handle(e);int p;
        GetWindowThreadProcessId(h,out p);
        if(h==IntPtr.Zero||p!=pid||!IsWindowEnabled(h)||!IsWindowVisible(h))throw new Exception("control");
        var r=e.Current.BoundingRectangle;
        if(r.IsEmpty||r.Width<2||r.Height<2)throw new Exception("bounds");
        var xy=new IntPtr((int)(r.Width/2)+((int)(r.Height/2)<<16));
        if(!PostMessage(h,0x201,new IntPtr(1),xy)||!PostMessage(h,0x202,IntPtr.Zero,xy))throw new Exception("click");
    }
    static void Init(){
        SetProcessDPIAware();
        var ps=Process.GetProcessesByName("bambu-studio").Where(x=>x.MainWindowHandle!=IntPtr.Zero).ToList();
        if(ps.Count!=1)throw new Exception("instance");
        pid=ps[0].Id;
        var studio=ps[0];
        var path=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),"Bambu Studio","bambu-studio.exe");
        if(!String.Equals(studio.MainModule.FileName,path,StringComparison.OrdinalIgnoreCase)||IsIconic(studio.MainWindowHandle))
            throw new Exception("studio");
        main=E.FromHandle(studio.MainWindowHandle);
    }
    static E Win(string name){return One(All(main).Where(e=>e.Current.ControlType==ControlType.Window&&Name(e)==name));}
    static void Invoke(E e){((InvokePattern)e.GetCurrentPattern(InvokePattern.Pattern)).Invoke();}
    static void SetColor(E w,string rgb){
        string[] labels={"Rouge","Vert","Bleu"};
        for(int i=0;i<3;i++){
            int num=Convert.ToInt32(rgb.Substring(1+i*2,2),16);
            var edit=One(All(w).Where(e=>e.Current.AutomationId==(706+i).ToString()&&e.Current.ControlType==ControlType.Edit&&Name(e).StartsWith(labels[i])));
            var val=(ValuePattern)edit.GetCurrentPattern(ValuePattern.Pattern);
            val.SetValue(num.ToString());
            if(val.Current.Value!=num.ToString())throw new Exception("rgb");
        }
        Invoke(Named(w,"OK"));
    }
    static E Text(E e,string n){return One(All(e).Where(x=>x.Current.ControlType==ControlType.Text&&Name(x)==n));}
    static E Parent(E e){return TreeWalker.ControlViewWalker.GetParent(e);}
    static E Panel(E e,string label){return One(All(e).Where(x=>x.Current.ControlType==ControlType.Pane&&Name(x)==label));}
    static E Wait(Func<E> find){
        var watch=Stopwatch.StartNew();
        do {
            Thread.Sleep(120);
            var e=find();if(e!=null)return e;
        }while(watch.ElapsedMilliseconds<2800);
        throw new Exception("timeout");
    }
    static bool Recent(string s){
        DateTimeOffset d;
        if(!DateTimeOffset.TryParse(s,CultureInfo.InvariantCulture,DateTimeStyles.AssumeUniversal,out d))return false;
        double age=(DateTimeOffset.UtcNow-d).TotalSeconds;
        return age>=-4&&age<18;
    }
    public class Tray {
        public string slot,at,tagRef,material,color,profileId;
        public bool writable;
    }
    public class Report {
        public string at,phase,error;
        public bool studioMatched;
        public bool? partial;
        public Tray[] trays;
    }
    static Report Current(string[] a){
        string path=Path.Combine(AppDomain.CurrentDomain.BaseDirectory,"..","direct.json");
        var data=new JavaScriptSerializer().Deserialize<Report>(File.ReadAllText(path));
        if(!data.studioMatched||data.partial!=false||!Recent(data.at)||
          (data.phase!="FINISH"&&data.phase!="IDLE")||!String.IsNullOrEmpty(data.error))return null;
        string slot=a[0]=="Externe 2"?a[0]:"AMS 1 · "+a[0].Substring(1);
        var t=data.trays.Single(x=>x.slot==slot);
        if(!t.writable||!Recent(t.at)||!String.IsNullOrEmpty(t.tagRef)||t.profileId!=a[2]||
          (t.material+" "+t.color).ToUpperInvariant()!=a[1])return null;
        return data;
    }
    static E Target(string[] a,Report report){
        if(!main.Current.IsEnabled||IsIconic(Handle(main))||Dialog()!=null)return null;
        var els=All(main).ToList();
        if(!els.Any(x=>Name(x)=="État")||els.Count(x=>Name(x)=="0.4 Std")!=2)return null;
        var buttons=els.Where(x=>x.Current.ControlType==ControlType.Button&&!x.Current.IsOffscreen).ToList();
        foreach(string chip in new[]{"AMS 0","AMS 255"}){
            var b=One(buttons.Where(x=>Name(x)==chip));
            if(b==null||!b.Current.ClassName.Split(' ').Contains("active"))return null;
        }
        // Recouper également les matières visibles de l'AMS et de l'externe.
        foreach(var t in report.trays){
            var label=t.slot=="Externe 2"?"Ext":Regex.IsMatch(t.slot,@"^AMS 1 · [1-4]$")?"A"+t.slot.Last():"";
            if(label!=""&&buttons.Count(x=>Name(x)==label+" "+t.material)!=1)return null;
        }
        string name=(a[0]=="Externe 2"?"Ext":a[0])+" "+a[1].Split(' ')[0];
        var card=One(buttons.Where(x=>Name(x)==name&&x.Current.ClassName.Contains("ams-slot-card")));
        if(card==null)return null;
        return One(All(card).Where(x=>x.Current.ControlType==ControlType.Button&&Name(x)=="Edit filament"&&x.Current.IsEnabled));
    }
    static E Selector(E dialog){
        return One(All(dialog).Where(e=>e.Current.ControlType==ControlType.Pane&&e.Current.ClassName=="wxWindow"&&
          e.Current.BoundingRectangle.Height<65&&All(e).Any(x=>x.Current.ControlType==ControlType.Image&&Name(x)!="")));
    }
    // Studio peut préfixer le code RGBA par le nom localisé de la teinte.
    internal static bool MatchesColorLabel(string text,string rgb){
        if(!Regex.IsMatch(rgb,@"\A#[0-9A-F]{6}\z"))return false;
        string suffix="("+rgb+"FF)";
        if(!text.EndsWith(suffix,StringComparison.OrdinalIgnoreCase))return false;
        int n=text.Length-suffix.Length;
        return n==0||(n>1&&char.IsWhiteSpace(text[n-1])&&text.IndexOfAny(new[]{'#','\r','\n'},0,n)<0);
    }
    static bool ColorIs(E d,string rgb){
        return All(d).Count(e=>e.Current.ControlType==ControlType.Text&&MatchesColorLabel(Name(e),rgb))==1;
    }
    static bool ProfileIs(E d,string wanted){
        var field=Selector(d);
        return field!=null&&Text(field,wanted)!=null;
    }
    static void Choose(E d,string wanted){
        if(ProfileIs(d,wanted))return;
        Press(Selector(d));
        var list=Wait(()=>Win("Sélectionner Filament"));
        Press(Panel(list,"Configurations système"));
        string vendor=wanted.StartsWith("Bambu ")?"Bambu Lab":Regex.Split(wanted,@" (?:PLA|PETG)\b")[0];
        var brand=Wait(()=>Text(list,vendor));
        Press(Parent(brand));
        var row=Wait(()=>Text(list,wanted));
        Press(Parent(row));
        Thread.Sleep(160);
        if(Text(list,wanted)==null)throw new Exception("preset");
        Press(Panel(list,"Confirmer"));
        Wait(()=>d.Current.IsEnabled&&ProfileIs(d,wanted)?d:null);
    }
    static void Paint(E d,string rgb){
        if(ColorIs(d,rgb))return;
        var image=One(All(d).Where(e=>e.Current.ControlType==ControlType.Image&&Name(e)==""&&
          e.Current.BoundingRectangle.Width>0&&e.Current.BoundingRectangle.Width<45));
        if(image==null||Parent(image).Current.ClassName!="wxWindow")throw new Exception("palette");
        Press(Parent(image));
        var colors=Wait(()=>Win("Couleurs"));
        SetColor(colors,rgb);
        Wait(()=>d.Current.IsEnabled&&ColorIs(d,rgb)?d:null);
    }
    static void ClosePrepared(E d){
        if(d==null)return;
        try{
            var colors=Win("Couleurs");
            if(colors!=null){Invoke(Named(colors,"Annuler"));Thread.Sleep(160);}
            var list=Win("Sélectionner Filament");
            if(list!=null){Press(Panel(list,"Fermer"));Thread.Sleep(160);}
            if(d.Current.IsEnabled)Press(Panel(d,"Fermer"));
        }catch{}
    }
    static int Main(string[] a){
        if(a.Length!=6||!Regex.IsMatch(a[0],@"^(A[1-4]|Externe 2)$")||
           !Regex.IsMatch(a[1],@"^[A-Z0-9 .()+/_-]{1,50} #[0-9A-F]{6}$")||
           !Regex.IsMatch(a[3],@"^[\w. +()-]{1,50} (?:PLA|PETG)(?: [\w.+-]+)*$")||
           !Regex.IsMatch(a[4],@"^#[0-9A-F]{6}$")||!Regex.IsMatch(a[5],@"^(G[A-Z0-9]{4}|P[0-9a-fA-F]{7})$"))return 5;
        int failure=2;
        E dialog=null;
        try{
            Init();
            var report=Current(a);
            if(report==null)return 3;
            var target=Target(a,report);
            if(target==null)return 2;
            Invoke(target);
            dialog=Wait(()=>Dialog());
            if(!ColorIs(dialog,a[1].Substring(a[1].Length-7))||Selector(dialog)==null)return 3;
            var old=One(All(Selector(dialog)).Where(x=>x.Current.ControlType==ControlType.Text));
            if(old==null||!Name(old).ToUpperInvariant().Split(' ').Contains(a[1].Split(' ')[0]))return 3;
            failure=4;
            Choose(dialog,a[3]);
            failure=5;
            Paint(dialog,a[4]);
            // Ne valider que si le site et le relevé local confirment encore le même choix.
            Console.WriteLine("READY");Console.Out.Flush();
            if(Console.ReadLine()!="CONFIRM"||Current(a)==null)return 3;
            if(!dialog.Current.IsEnabled||!ProfileIs(dialog,a[3])||!ColorIs(dialog,a[4])||
               Handle(Dialog())!=Handle(dialog)||IsIconic(Handle(main)))return 3;
            var confirm=Panel(dialog,"Confirmer");
            Press(confirm);
            for(int i=0;i<15;i++){
                Thread.Sleep(150);
                if(Dialog()==null){dialog=null;return 0;}
            }
            return 5;
        }catch{return failure;}
        finally{ClosePrepared(dialog);}
    }
}
