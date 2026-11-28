import fs from 'fs';
import path from 'path';

const plistPath = path.resolve('ios/App/App/Info.plist');
if (!fs.existsSync(plistPath)) {
  console.log('Info.plist not found yet, skipping patch.');
  process.exit(0);
}

let plist = fs.readFileSync(plistPath, 'utf8');

// 1. Add UIBackgroundModes -> audio for multitasking & lockscreen audio
if (!plist.includes('<key>UIBackgroundModes</key>')) {
  const bgBlock = `\t<key>UIBackgroundModes</key>\n\t<array>\n\t\t<string>audio</string>\n\t</array>\n`;
  plist = plist.replace('</dict>\n</plist>', `${bgBlock}</dict>\n</plist>`);
}

// 2. Allow HTTPS & local LAN Backend (http://192.168.x.x:8000) during dev
if (!plist.includes('<key>NSAppTransportSecurity</key>')) {
  const atsBlock = `\t<key>NSAppTransportSecurity</key>\n\t<dict>\n\t\t<key>NSAllowsArbitraryLoads</key>\n\t\t<true/>\n\t</dict>\n`;
  plist = plist.replace('</dict>\n</plist>', `${atsBlock}</dict>\n</plist>`);
}

fs.writeFileSync(plistPath, plist, 'utf8');
console.log('Patched ios/App/App/Info.plist with UIBackgroundModes (audio) and ATS.');
