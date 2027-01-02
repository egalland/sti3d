// Test hors ligne du libellé de couleur sans ouverture de Bambu Studio.
using System;

class StudioProfileColorTest {
    static void Check(string label,string rgb,bool expected){
        if(StudioProfile.MatchesColorLabel(label,rgb)!=expected)
            throw new Exception("Échec du contrôle de couleur : "+label);
    }
    static int Main(){
        const string color="#AABBCC";
        Check("(#AABBCCFF)",color,true);
        Check("Ma teinte (#aabbccff)",color,true);
        Check("Teinte 1\u00a0(#AABBCCFF)",color,true);
        Check("Autre (#AABBCEFF)",color,false);
        Check("(#AABBCC00)",color,false);
        Check("Nom (#AABBCC)",color,false);
        Check("Nom (#AABBCCFF) suite",color,false);
        Check("(#FFEEDDFF) (#AABBCCFF)",color,false);
        Check("Teinte\n (#AABBCCFF)",color,false);
        Check("Sans séparation(#AABBCCFF)",color,false);
        Check("Nom de teinte",color,false);
        Check("(#AABBCCFF)","#AABB",false);
        Check("(#000000FF)","#000000",true);
        Console.WriteLine("13 contrôles des libellés de teinte réussis.");
        return 0;
    }
}
