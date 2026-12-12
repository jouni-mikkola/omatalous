; The Windows installer of Omatalous (Inno Setup 6). Built by tools/windows/installer.ps1:
;   ISCC /DPayload=<payload folder> /DVersion=<X.Y.Z> /DUrl=<the project's address> /DOut=<folder> omatalous.iss
;
; It unpacks the payload (tools/windows/payload.mjs) under Program Files and calls the helper in it. The helper does the
; rest (service, account, access lists, port, shortcut address), so an install, an install over an older one and the
; in-app update take one path. The uninstaller calls the same helper; the household's data stays unless /PURGE is given
; or the question is answered with yes.
;
; This file is UTF-8 with a byte order mark, which the compiler needs for the Finnish texts.

#ifndef Payload
  #error Payload is not set: build with tools/windows/installer.ps1
#endif
#ifndef Version
  #error Version is not set: build with tools/windows/installer.ps1
#endif
#ifndef Url
  #error Url is not set: build with tools/windows/installer.ps1
#endif
#ifndef Out
  #define Out "."
#endif

[Setup]
AppId={{5A811078-9655-4888-9167-0C876588478C}
AppName=Omatalous
AppVersion={#Version}
AppVerName=Omatalous {#Version}
AppPublisher=Omatalous
AppPublisherURL={#Url}
VersionInfoVersion={#Version}
DefaultDirName={autopf}\Omatalous
DisableDirPage=yes
DisableProgramGroupPage=yes
UsePreviousAppDir=no
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
Compression=lzma2/max
SolidCompression=yes
OutputDir={#Out}
OutputBaseFilename=omatalous-{#Version}-windows-x64-setup
SetupIconFile={#Payload}\omatalous.ico
UninstallDisplayIcon={app}\omatalous.ico
UninstallDisplayName=Omatalous
WizardStyle=modern
CloseApplications=no
SetupLogging=yes

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "finnish"; MessagesFile: "compiler:Languages\Finnish.isl"

[CustomMessages]
english.LanAccess=Let the other devices of the home network open Omatalous (a phone, another computer)
finnish.LanAccess=Salli kotiverkon muiden laitteiden avata Omatalous (puhelin, toinen tietokone)
english.Starting=Starting Omatalous...
finnish.Starting=Käynnistetään Omatalous...
english.StartFailed=Omatalous was installed but did not start. The log is in the folder %1.
finnish.StartFailed=Omatalous asennettiin, mutta se ei käynnistynyt. Loki on kansiossa %1.
english.LinkFailed=Omatalous is installed. Run the installer again to get a new setup link. Your data will be kept.
finnish.LinkFailed=Omatalous on asennettu. Saat uuden aloituslinkin suorittamalla asennusohjelman uudelleen. Tietosi säilyvät.
english.OpenApp=Open Omatalous in the browser
finnish.OpenApp=Avaa Omatalous selaimessa
english.AskPurge=Remove the household's data too (accounts, transactions, settings)?%n%nNo keeps it in the folder %1, where a later install finds it.
finnish.AskPurge=Poistetaanko myös talouden tiedot (tilit, tapahtumat, asetukset)?%n%nEi säilyttää ne kansiossa %1, josta myöhempi asennus löytää ne.

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"
Name: "lan"; Description: "{cm:LanAccess}"; Flags: unchecked

[Files]
Source: "{#Payload}\*"; DestDir: "{app}\versions\{#Version}"; Flags: recursesubdirs createallsubdirs ignoreversion

[Icons]
; the helper writes Omatalous.url with the port this install runs on
Name: "{autoprograms}\Omatalous"; Filename: "{app}\Omatalous.url"; IconFilename: "{app}\omatalous.ico"
Name: "{autodesktop}\Omatalous"; Filename: "{app}\Omatalous.url"; IconFilename: "{app}\omatalous.ico"; Tasks: desktopicon

[UninstallDelete]
Type: filesandordirs; Name: "{app}"

[Code]
var
  Link: String;
  Failure: String;
  OpenApp: TNewCheckBox;
  Purge: Boolean;

function DataRoot: String;
begin
  Result := ExpandConstant('{commonappdata}\Omatalous');
end;

{ Runs the helper of a version folder and writes what it said to the log. }
function Helper(Dir, Command: String; var LastLine: String): Boolean;
var
  Code, I: Integer;
  Output: TExecOutput;
begin
  LastLine := '';
  Result := ExecAndCaptureOutput(Dir + '\node.exe', '"' + Dir + '\dist\win-helper.js" ' + Command, '', SW_HIDE, ewWaitUntilTerminated, Code, Output) and (Code = 0);
  for I := 0 to GetArrayLength(Output.StdOut) - 1 do
  begin
    if Command <> 'setup-link' then Log('helper ' + Command + ': ' + Output.StdOut[I]);
    if Output.StdOut[I] <> '' then LastLine := Output.StdOut[I];
  end;
  if Command <> 'setup-link' then
    for I := 0 to GetArrayLength(Output.StdErr) - 1 do Log('helper ' + Command + ' (error): ' + Output.StdErr[I]);
  if not Result then Log('helper ' + Command + ' ended with ' + IntToStr(Code));
end;

{ The maintenance task (apps/server/src/windows/task.ts) runs the helper of one version folder once a minute: a run is
  ended and the task removed. Nothing happens when there is none. }
procedure RemoveMaintenanceTask;
var
  Code: Integer;
begin
  Exec(ExpandConstant('{sys}\schtasks.exe'), '/End /TN "Omatalous maintenance"', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Exec(ExpandConstant('{sys}\schtasks.exe'), '/Delete /TN "Omatalous maintenance" /F', '', SW_HIDE, ewWaitUntilTerminated, Code);
  if Code = 0 then Sleep(2000);
end;

{ The running server and a run of the maintenance task hold their files open: both are stopped before the files are
  replaced. The helper starts the server and makes the task again. }
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Code: Integer;
begin
  RemoveMaintenanceTask;
  Exec(ExpandConstant('{sys}\net.exe'), 'stop Omatalous', '', SW_HIDE, ewWaitUntilTerminated, Code);
  Result := '';
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Command, Line: String;
  Code: Integer;
begin
  { A Run entry logs its filename. The setup address contains a one-time code. }
  if CurStep = ssDone then
  begin
    if (Link <> '') and (not WizardSilent) and OpenApp.Visible and OpenApp.Checked then
      if not ShellExecAsOriginalUser('open', Link, '', '', SW_SHOWNORMAL, ewNoWait, Code) then
      begin
        Failure := CustomMessage('LinkFailed');
        MsgBox(Failure, mbError, MB_OK);
      end;
    exit;
  end;
  if CurStep <> ssPostInstall then exit;
  Command := 'install';
  if WizardIsTaskSelected('lan') then Command := Command + ' --lan';
  WizardForm.StatusLabel.Caption := CustomMessage('Starting');
  if not Helper(ExpandConstant('{app}\versions\{#Version}'), Command, Line) then
  begin
    Failure := FmtMessage(CustomMessage('StartFailed'), [DataRoot + '\logs']);
    SuppressibleMsgBox(Failure, mbError, MB_OK, IDOK);
    exit;
  end;
  { the address to open: with the one-time code of the first user while there is none }
  if Helper(ExpandConstant('{app}\versions\{#Version}'), 'setup-link', Line) and (Pos('http://localhost:', Line) = 1) then
    Link := Line
  else
  begin
    Failure := CustomMessage('LinkFailed');
    SuppressibleMsgBox(Failure, mbError, MB_OK, IDOK);
  end;
end;

function GetCustomSetupExitCode: Integer;
begin
  if Failure <> '' then Result := 20 else Result := 0;
end;

procedure InitializeWizard;
begin
  OpenApp := TNewCheckBox.Create(WizardForm);
  OpenApp.Parent := WizardForm.FinishedPage;
  OpenApp.Caption := CustomMessage('OpenApp');
  OpenApp.Checked := True;
  OpenApp.Visible := False;
end;

procedure CurPageChanged(CurPageID: Integer);
begin
  if CurPageID <> wpFinished then exit;
  if Failure <> '' then
  begin
    WizardForm.FinishedHeadingLabel.Caption := 'Omatalous';
    WizardForm.FinishedLabel.Caption := Failure;
  end
  else
  begin
    OpenApp.SetBounds(WizardForm.FinishedLabel.Left, WizardForm.FinishedLabel.Top +
      WizardForm.FinishedLabel.Height + ScaleY(12), WizardForm.FinishedLabel.Width, ScaleY(24));
    OpenApp.Visible := (Link <> '') and (not WizardForm.YesRadio.Visible);
  end;
end;

function InitializeUninstall: Boolean;
var
  I: Integer;
begin
  Purge := False;
  for I := 1 to ParamCount do
    if CompareText(ParamStr(I), '/PURGE') = 0 then Purge := True;
  if (not Purge) and (not UninstallSilent) then
    Purge := MsgBox(FmtMessage(CustomMessage('AskPurge'), [DataRoot]), mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES;
  Result := True;
end;

{ A version folder with a helper in it: an update may have replaced the one this installer brought. }
function InstalledVersionDir: String;
var
  Found: TFindRec;
  Dir: String;
begin
  Result := '';
  if FindFirst(ExpandConstant('{app}\versions\*'), Found) then
  begin
    try
      repeat
        Dir := ExpandConstant('{app}\versions\') + Found.Name;
        if (Found.Name <> '.') and (Found.Name <> '..') and FileExists(Dir + '\node.exe') and FileExists(Dir + '\dist\win-helper.js') then Result := Dir;
      until not FindNext(Found);
    finally
      FindClose(Found);
    end;
  end;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Command, Line, Dir: String;
  Code: Integer;
begin
  if CurUninstallStep <> usUninstall then exit;
  Command := 'uninstall';
  if Purge then Command := Command + ' --purge';
  Dir := InstalledVersionDir;
  { here too: the helper of an older version folder does not know the task }
  RemoveMaintenanceTask;
  if (Dir = '') or (not Helper(Dir, Command, Line)) then
  begin
    { without a working helper the service is still taken away, so that the files can go }
    Exec(ExpandConstant('{sys}\net.exe'), 'stop Omatalous', '', SW_HIDE, ewWaitUntilTerminated, Code);
    Exec(ExpandConstant('{sys}\sc.exe'), 'delete Omatalous', '', SW_HIDE, ewWaitUntilTerminated, Code);
    if Purge then DelTree(DataRoot, True, True, True);
  end;
end;
