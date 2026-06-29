' Launches the bot in the background with no visible window.
' Double-click this to run it silently (e.g. for 24/7 use / Startup folder).
' To stop it, open Task Manager and end the "node.exe" process.
Set shell = CreateObject("WScript.Shell")
scriptDir = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
shell.CurrentDirectory = scriptDir
shell.Run "node index.js", 0, False
