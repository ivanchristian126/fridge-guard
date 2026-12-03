' FridgeGuard Notifier - jalankan di background tanpa jendela terminal.
' Dipanggil otomatis saat Windows menyala (dipasang oleh pasang-otomatis.bat).
' Bisa juga di-double-click untuk menyalakan notifier secara manual.
' Log notifier ditulis ke notifier\data\notifier.log
Set fso = CreateObject("Scripting.FileSystemObject")
folder = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
If Not fso.FolderExists(folder & "\data") Then fso.CreateFolder(folder & "\data")
q = Chr(34)
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = folder
sh.Run "cmd /c " & q & "node " & q & folder & "\notifier.js" & q & " > " & q & folder & "\data\notifier.log" & q & " 2>&1" & q, 0, False
