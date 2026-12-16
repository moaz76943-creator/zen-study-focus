const fs = require('fs');
const path = require('path');
const webDir = path.resolve('/home/runner/work/zen-study-focus/zen-study-focus/android/app/src/main/assets/web');

// Extract all onclick handler names from index.html
const htmlContent = fs.readFileSync(path.join(webDir, 'index.html'), 'utf8');

const onclickNames = new Set();
let onclickMatch;
const onclickRegex = /onclick\s*=\s*"([^"]+)"/g;
while ((onclickMatch = onclickRegex.exec(htmlContent)) !== null) {
  onclickNames.add(onclickMatch[1].trim());
}

// Extract all function names from all web JS files
const funcNames = new Set();
const funcRegex = /function\s+([a-zA-Z_$][\w$]*)\s*\([^)]*\)\s*\{/g;

function walkDir(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const ent of entries) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walkDir(p);
    else if (ent.name.endsWith('.js')) {
      try {
        const content = fs.readFileSync(p, 'utf8');
        let m;
        while ((m = funcRegex.exec(content)) !== null) {
          funcNames.add(m[1]);
        }
      } catch (e) {}
    }
  }
}
walkDir(webDir);

// Also check function declarations with arrow syntax: const name = () => {...} and var name = ...
const arrowRegex = /(?:^|[;{}\n\r])\s*(?:(?:const|let|var)\s+)?([a-zA-Z_$][\w$]*)\s*=\s*(?:(?:async\s*)?function|\([^)]*\)\s*=>)\s*\{/gm;
walkDir(webDir);
for (const ent of []) {}
const jsFiles = [];
function collectJS(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const ent of entries) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) collectJS(p);
    else if (ent.name.endsWith('.js')) jsFiles.push(p);
  }
}
collectJS(webDir);
let arrowContent;
for (const f of jsFiles) {
  try {
    arrowContent = fs.readFileSync(f, 'utf8');
    let am;
    while ((am = arrowRegex.exec(arrowContent)) !== null) {
      funcNames.add(am[1]);
    }
  } catch (e) {}
}
// Also handle "name: function() {" style object methods
const methodRegex = /([a-zA-Z_$][\w$]*)\s*:\s*(?:async\s*)?function\s*\(/gm;
for (const f of jsFiles) {
  try {
    arrowContent = fs.readFileSync(f, 'utf8');
    let am;
    while ((am = methodRegex.exec(arrowContent)) !== null) {
      funcNames.add(am[1]);
    }
  } catch (e) {}
}

// Check for dead buttons
const deadButtons = [];
for (const onclickName of onclickNames) {
  const simpleName = onclickName.replace(/\(.*$/, '').trim();
  // Skip chains like "window.X && ..." - handle separately
  if (simpleName.includes('window.') || simpleName.includes('typeof')) {
    continue;
  }
  if (!funcNames.has(simpleName)) {
    deadButtons.push(onclickName);
  }
}

console.log('=== DEAD BUTTONS (onclick handlers referencing undefined functions) ===');
if (deadButtons.length > 0) {
  console.log('Found', deadButtons.length, 'dead buttons:');
  deadButtons.forEach(btn => console.log('  ', btn));
} else {
  console.log('✓ No dead buttons found');
}

console.log('\nTotal unique function names defined:', funcNames.size);
console.log('Total onclick handlers:', onclickNames.size);
