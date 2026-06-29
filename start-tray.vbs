' Launches the tray app with no console window — just the tray icon.
' Double-click this for 24/7 use, or put a shortcut to it in shell:startup.
' To stop it: right-click the tray icon and choose Quit.
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
scriptDir = fso.GetParentFolderName(WScript.ScriptFullName)
shell.CurrentDirectory = scriptDir
' Builds the UI (if needed) then launches the tray app with no console window.
shell.Run "cmd /c npm run tray", 0, False
