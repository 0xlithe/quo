' Launches QuO with no console window — just the tray icon.
' Double-click Statusquo-tray.lnk (Q icon) for daily use, or this script.
' To stop it: right-click the tray icon and choose Quit.
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
shell.CurrentDirectory = scriptDir

ico = scriptDir & "\assets\icon.ico"
lnkPath = scriptDir & "\Statusquo-tray.lnk"
If fso.FileExists(ico) Then
  Set sc = shell.CreateShortcut(lnkPath)
  sc.TargetPath = "wscript.exe"
  sc.Arguments = "//nologo """ & scriptDir & "\Statusquo-tray.vbs"""
  sc.WorkingDirectory = scriptDir
  sc.WindowStyle = 7
  sc.IconLocation = ico & ",0"
  sc.Description = "QuO"
  sc.Save
End If

shell.Run "cmd /c node scripts\launch-tray-silent.js", 0, False
