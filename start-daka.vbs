' Daka app launcher: start local static server, then open standalone window
Option Explicit
Dim fso, sh, base, pyw, script, url, edge
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")

base = fso.GetParentFolderName(WScript.ScriptFullName)
pyw = "C:\Users\Administrator\AppData\Local\Programs\Python\Python314\pythonw.exe"
If Not fso.FileExists(pyw) Then pyw = "pythonw.exe"

script = base & "\serve.py"
url = "http://127.0.0.1:8098/index.html"

sh.CurrentDirectory = base
On Error Resume Next
sh.Run """" & pyw & """ """ & script & """", 0, False
WScript.Sleep 1000

edge = sh.ExpandEnvironmentStrings("%ProgramFiles(x86)%") & "\Microsoft\Edge\Application\msedge.exe"
If fso.FileExists(edge) Then
  sh.Run """" & edge & """ --app=" & url, 1, False
Else
  sh.Run url, 1, False
End If