const bashLiteral = word => "'" + word.replaceAll("'", "'\\''") + "'";
const psLiteral = word => "'" + word.replaceAll("'", "''") + "'";
const powershell = 'powershell.exe -NoLogo -NoProfile -NonInteractive -EncodedCommand ';

// Keep stdin as UTF-8 even with Windows PowerShell 5.1. Both Git Bash and
// PowerShell can launch this fixed command regardless of characters in paths.
export function hookCommand(args, platform = process.platform, electronAsNode = false) {
  if (platform !== 'win32') return (electronAsNode ? 'ELECTRON_RUN_AS_NODE=1 ' : '') + args.map(bashLiteral).join(' ');
  const script = (electronAsNode ? "$env:ELECTRON_RUN_AS_NODE='1'; " : '') +
    '$OutputEncoding = [Console]::InputEncoding = [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); [Console]::In.ReadToEnd() | & ' + args.map(psLiteral).join(' ');
  return powershell + Buffer.from(script, 'utf16le').toString('base64');
}

export function referencesHook(command, file) {
  if (typeof command !== 'string') return false;
  if (command.startsWith(powershell)) {
    return Buffer.from(command.slice(powershell.length), 'base64').toString('utf16le').includes(psLiteral(file));
  }
  return command.includes(bashLiteral(file));
}
