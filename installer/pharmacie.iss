#define MyAppName "Pharmacie Bellamie"
#define MyAppVersion "1.0.0"
#define MyAppPublisher "Pharmacie Bellamie"
#define MyAppExeName "PHARMACIE-BELLAMIE.bat"
#define MyAppDemoExeName "PHARMACIE-BELLAMIE-DEMO.bat"
#define StageDir "C:\\tmp\\pharmacie-stage"

[Setup]
AppId={{B8F3A1C2-4D5E-6F7A-8B9C-0D1E2F3A4B5C}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={localappdata}\{#MyAppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
OutputDir=C:\tmp
OutputBaseFilename=Pharmacie-Bellamie-Setup
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
UninstallDisplayIcon={app}\{#MyAppExeName}

[Languages]
Name: "french"; MessagesFile: "compiler:Languages\French.isl"

[Tasks]
Name: "desktopicon"; Description: "Creer un raccourci sur le bureau"; GroupDescription: "Raccourcis :"

[Files]
Source: "{#StageDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"
Name: "{autoprograms}\{#MyAppName} (Formation)"; Filename: "{app}\{#MyAppDemoExeName}"; WorkingDir: "{app}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; Tasks: desktopicon
Name: "{autodesktop}\{#MyAppName} (Formation)"; Filename: "{app}\{#MyAppDemoExeName}"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "Lancer Pharmacie Bellamie"; Flags: nowait postinstall skipifsilent shellexec