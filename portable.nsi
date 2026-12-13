Unicode true
Name "Desktop Avatar"
OutFile "Avatar.exe"
RequestExecutionLevel user
SilentInstall silent
AutoCloseWindow true
Icon "app.ico"
SetCompressor /SOLID zlib
Section
 InitPluginsDir
 SetOutPath "$PLUGINSDIR\Avatar"
 File /r "release\*"
 ExecWait '"$OUTDIR\Desktop Avatar.exe"'
SectionEnd
