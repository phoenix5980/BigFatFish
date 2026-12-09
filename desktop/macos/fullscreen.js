// Run by macOS's built-in JavaScript for Automation. Only geometry and window
// ownership are needed. No window titles, screen images or AX access.
ObjC.import('AppKit');
ObjC.import('CoreGraphics');
ObjC.bindFunction('getppid', ['int', []]);

// A full-screen Space can keep the menu bar visible, leaving its application's
// window smaller than the display. Read the active display's Space type when
// WindowServer exposes it, and retain the public window-bounds fallback.
let spaceConnection = null;
try {
  ObjC.bindFunction('CGSMainConnectionID', ['int', []]);
  ObjC.bindFunction('CGSCopyManagedDisplaySpaces', ['void *', ['int']]);
  ObjC.bindFunction('CGSCopyActiveMenuBarDisplayIdentifier', ['void *', ['int']]);
  spaceConnection = $.CGSMainConnectionID();
} catch (_) {}

function inFullscreenSpace() {
  if (spaceConnection === null) return false;
  try {
    const screens = ObjC.castRefToObject($.CGSCopyManagedDisplaySpaces(spaceConnection));
    let active = null;
    if (Number(screens.count) > 1) {
      active = ObjC.unwrap(ObjC.castRefToObject($.CGSCopyActiveMenuBarDisplayIdentifier(spaceConnection)));
    }
    for (let i = 0; i < screens.count; i++) {
      const screen = screens.objectAtIndex(i);
      if (active && ObjC.unwrap(screen.objectForKey('Display Identifier')) !== active) continue;
      return Number(screen.objectForKey('Current Space').objectForKey('type').intValue) === 4;
    }
  } catch (_) { spaceConnection = null; }
  return false;
}

function foregroundIsFullscreen(whalePid) {
  if (inFullscreenSpace()) return true;
  if (Number($.NSApplication.sharedApplication.currentSystemPresentationOptions) & (1 << 10)) return true;
  const displays = $.NSScreen.screens;
  const bounds = [];
  for (let i = 0; i < displays.count; i++) {
    const number = displays.objectAtIndex(i).deviceDescription.objectForKey('NSScreenNumber');
    bounds.push($.CGDisplayBounds(Number(number.unsignedIntValue)));
  }
  const list = ObjC.castRefToObject($.CGWindowListCopyWindowInfo(
    $.kCGWindowListOptionOnScreenOnly | $.kCGWindowListExcludeDesktopElements, $.kCGNullWindowID));
  for (let i = 0; i < list.count; i++) {
    const entry = list.objectAtIndex(i);
    if (Number(entry.objectForKey('kCGWindowLayer').intValue) !== 0 ||
        Number(entry.objectForKey('kCGWindowOwnerPID').intValue) === whalePid ||
        Number(entry.objectForKey('kCGWindowAlpha').doubleValue) <= 0) continue;
    const box = ObjC.deepUnwrap(entry.objectForKey('kCGWindowBounds'));
    if (!box || box.Width < 2 || box.Height < 2) continue;
    const intersects = bounds.some(d => box.X < d.origin.x + d.size.width && box.X + box.Width > d.origin.x &&
      box.Y < d.origin.y + d.size.height && box.Y + box.Height > d.origin.y);
    if (!intersects) continue;
    return bounds.some(d => Math.abs(box.X - d.origin.x) <= 1 && Math.abs(box.Y - d.origin.y) <= 1 &&
      Math.abs(box.Width - d.size.width) <= 1 && Math.abs(box.Height - d.size.height) <= 1);
  }
  return false;
}

function run(args) {
  const parentPid = Number(args[0]), output = $.NSFileHandle.fileHandleWithStandardOutput;
  let last;
  while ($.getppid() === parentPid) {
    const active = foregroundIsFullscreen(parentPid);
    if (active !== last) {
      output.writeData($(active ? 'fullscreen:1\n' : 'fullscreen:0\n').dataUsingEncoding($.NSUTF8StringEncoding));
      last = active;
    }
    delay(0.4);
  }
}
