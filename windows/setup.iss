[Setup]
AppId=KaoyanRead.Workbench.Windows
AppName=KaoyanRead AI
AppVersion=0.1.0
DefaultDirName={localappdata}\Programs\KaoyanRead AI
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputBaseFilename=KaoyanRead-Setup-x64
Compression=lzma2/fast
SolidCompression=yes
DisableProgramGroupPage=yes
UninstallDisplayName=KaoyanRead AI
LicenseFile={#Stage}\LICENSE
AppMutex=KaoyanReadWorkbenchDesktop

[Files]
Source: "{#Stage}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\KaoyanRead AI"; Filename: "{app}\runtime\pythonw.exe"; Parameters: """{app}\desktop.pyw"""; WorkingDir: "{app}"
Name: "{autodesktop}\KaoyanRead AI"; Filename: "{app}\runtime\pythonw.exe"; Parameters: """{app}\desktop.pyw"""; WorkingDir: "{app}"

[Run]
Filename: "{app}\runtime\pythonw.exe"; Parameters: """{app}\desktop.pyw"""; Description: "Open KaoyanRead AI"; Flags: postinstall nowait skipifsilent
