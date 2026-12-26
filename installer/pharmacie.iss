#define MyAppName "Pharmacie Bellamie"
#define MyAppVersion "1.4.0"
#define MyAppPublisher "Pharmacie Bellamie"
#define MyAppExeName "PharmacieBellamie.exe"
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
SetupIconFile=assets\pharmacie.ico
Compression=lzma2/fast
SolidCompression=yes
WizardStyle=modern
UninstallDisplayIcon={app}\{#MyAppExeName}

[Languages]
Name: "french"; MessagesFile: "compiler:Languages\French.isl"

[Tasks]
Name: "desktopicon"; Description: "Creer un raccourci sur le bureau"; GroupDescription: "Raccourcis :"

[Files]
; Les dossiers de donnees (data, data-demo) et les journaux (logs) ne font JAMAIS partie du paquet :
; une mise a jour ou une reinstallation ne peut donc pas ecraser les donnees de la pharmacie.
Source: "{#StageDir}\*"; DestDir: "{app}"; Excludes: "data\*,data-demo\*,logs\*,*.db,*.db-wal,*.db-shm"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"
Name: "{autoprograms}\{#MyAppName} (Formation)"; Filename: "{app}\{#MyAppExeName}"; Parameters: "--demo"; WorkingDir: "{app}"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; Tasks: desktopicon
Name: "{autodesktop}\{#MyAppName} (Formation)"; Filename: "{app}\{#MyAppExeName}"; Parameters: "--demo"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "Lancer Pharmacie Bellamie"; Flags: nowait postinstall skipifsilent

[Code]
function StopOne(ExePath, Params: String): Boolean;
var
  ResultCode: Integer;
begin
  Result := True;
  if not FileExists(ExePath) then Exit;
  Exec(ExePath, Params, '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Result := (ResultCode = 0);
end;

procedure BackupDatabase();
var
  Src, DstDir, Dst: String;
begin
  Src := ExpandConstant('{app}\data\pharmacie.db');
  if not FileExists(Src) then Exit;
  DstDir := ExpandConstant('{app}\data\pre-upgrade-backups');
  if not ForceDirectories(DstDir) then Exit;
  Dst := DstDir + '\pharmacie-' + GetDateTimeString('yyyymmdd-hhnnss', '-', ':') + '.db';
  CopyFile(Src, Dst, False);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ExePath: String;
begin
  Result := '';
  ExePath := ExpandConstant('{app}\{#MyAppExeName}');
  // Arret propre de l'application (mode comptoir et mode formation) avant de remplacer les fichiers.
  if not StopOne(ExePath, '--stop') or not StopOne(ExePath, '--stop --demo') then
  begin
    Result := 'Pharmacie Bellamie est encore en cours d''execution. Fermez l''application puis reessayez.';
    Exit;
  end;
  // Copie de securite de la base avant mise a jour.
  BackupDatabase();
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  DataDir: String;
begin
  if CurUninstallStep = usUninstall then
  begin
    // Arreter l'application avant la desinstallation, sans toucher aux donnees.
    StopOne(ExpandConstant('{app}\{#MyAppExeName}'), '--stop');
    StopOne(ExpandConstant('{app}\{#MyAppExeName}'), '--stop --demo');
  end;
  if CurUninstallStep = usPostUninstall then
  begin
    DataDir := ExpandConstant('{app}\data');
    if DirExists(DataDir) then
      MsgBox('Desinstallation terminee.' + #13#10#13#10 +
             'Vos donnees de pharmacie ont ete conservees dans :' + #13#10 + DataDir + #13#10#13#10 +
             'Elles seront retrouvees automatiquement si vous reinstallez l''application.', mbInformation, MB_OK);
  end;
end;
