# Propose Hivora dans « Ouvrir avec » pour les PDF, pour cette session de Windows seulement (HKCU).
# Le choix par défaut reste à la personne : Windows interdit aux programmes de le faire. `-Retirer` défait tout.
# À reprendre par l'installateur quand il existera.
param([string]$Programme = "$env:LOCALAPPDATA\hivora-browser-target\release\hivora-browser.exe", [switch]$Retirer)
$ErrorActionPreference = "Stop"
$classes = "HKCU:\Software\Classes"
$capacites = "Software\Hivora Browser\Capabilities"

if ($Retirer) {
    foreach ($cle in "$classes\Hivora.PDF", "HKCU:\Software\Hivora Browser") {
        if (Test-Path $cle) { Remove-Item $cle -Recurse }
    }
    Remove-ItemProperty "$classes\.pdf\OpenWithProgids" "Hivora.PDF" -ErrorAction SilentlyContinue
    Remove-ItemProperty "HKCU:\Software\RegisteredApplications" "Hivora Browser" -ErrorAction SilentlyContinue
} else {
    if (-not (Test-Path -LiteralPath $Programme)) { throw "Programme introuvable : $Programme" }
    function Set-Valeur($cle, $nom, $valeur) {
        if (-not (Test-Path $cle)) { New-Item $cle -Force | Out-Null }
        Set-ItemProperty $cle $nom $valeur
    }
    Set-Valeur "$classes\Hivora.PDF" "(default)" "Document PDF"
    Set-Valeur "$classes\Hivora.PDF\Application" "ApplicationName" "Hivora Browser"
    Set-Valeur "$classes\Hivora.PDF\DefaultIcon" "(default)" "`"$Programme`",0"
    Set-Valeur "$classes\Hivora.PDF\shell\open\command" "(default)" "`"$Programme`" `"%1`""
    Set-Valeur "$classes\.pdf\OpenWithProgids" "Hivora.PDF" ""
    Set-Valeur "HKCU:\$capacites" "ApplicationName" "Hivora Browser"
    Set-Valeur "HKCU:\$capacites" "ApplicationDescription" "Navigateur, avec éditeur de PDF"
    Set-Valeur "HKCU:\$capacites\FileAssociations" ".pdf" "Hivora.PDF"
    Set-Valeur "HKCU:\Software\RegisteredApplications" "Hivora Browser" $capacites
}
# L'Explorateur relit ses associations.
Add-Type -Namespace Hivora -Name Shell -MemberDefinition '[DllImport("shell32.dll")] public static extern void SHChangeNotify(int e, uint f, IntPtr a, IntPtr b);'
[Hivora.Shell]::SHChangeNotify(0x08000000, 0, [IntPtr]::Zero, [IntPtr]::Zero)
