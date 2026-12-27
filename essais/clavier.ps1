# Quelle fenêtre d'Hivora tient le clavier, d'après Windows : une page web croit toujours l'avoir.
param([int]$Id)
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public static class K {
  [StructLayout(LayoutKind.Sequential)] public struct R { public int a,b,c,d; }
  [StructLayout(LayoutKind.Sequential)] public struct G { public int taille, etat; public IntPtr actif, clavier, capture, menu, bouge, curseur; public R r; }
  [DllImport("user32.dll")] public static extern bool GetGUIThreadInfo(uint t, ref G g);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint f);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  public static string T(IntPtr h) { var s = new StringBuilder(200); GetWindowText(h, s, 200); return s.ToString(); }
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, IntPtr p);
  public static string Fil(IntPtr f) { var g = new G(); g.taille = Marshal.SizeOf(g); GetGUIThreadInfo(GetWindowThreadProcessId(f, IntPtr.Zero), ref g); return T(GetAncestor(g.clavier, 2)); }
}
"@
[Console]::OutputEncoding = [Text.Encoding]::UTF8
[K]::Fil((Get-Process -Id $Id).MainWindowHandle)
