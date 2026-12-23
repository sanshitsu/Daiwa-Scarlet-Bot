Set Fso = CreateObject("Scripting.FileSystemObject")
Set WshShell = CreateObject("WScript.Shell")

ScriptDirectory = Fso.GetParentFolderName(WScript.ScriptFullName)
WshShell.CurrentDirectory = ScriptDirectory

' Jalankan launcher detached agar Daiwa hidup di background dan tercatat rapi di data\daiwa.log
Command = "cmd.exe /d /c npm start"

On Error Resume Next
WshShell.Run Command, 0, False
If Err.Number <> 0 Then
  WScript.Echo "Gagal menjalankan Daiwa Scarlet: " & Err.Description
  WScript.Quit 1
End If
