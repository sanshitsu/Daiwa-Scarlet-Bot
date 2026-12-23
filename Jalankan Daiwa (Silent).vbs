Set Fso = CreateObject("Scripting.FileSystemObject")
Set WshShell = CreateObject("WScript.Shell")

ScriptDirectory = Fso.GetParentFolderName(WScript.ScriptFullName)
LogPath = Fso.BuildPath(ScriptDirectory, "data\daiwa-silent.log")
DataDir = Fso.BuildPath(ScriptDirectory, "data")

If Not Fso.FolderExists(DataDir) Then
  Fso.CreateFolder(DataDir)
End If

WshShell.CurrentDirectory = ScriptDirectory
Command = "cmd.exe /d /c npm start >> " & Chr(34) & LogPath & Chr(34) & " 2>&1"

On Error Resume Next
WshShell.Run Command, 0, False
If Err.Number <> 0 Then
  WScript.Echo "Gagal menjalankan Daiwa Scarlet: " & Err.Description
  WScript.Quit 1
End If
