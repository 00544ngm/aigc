import { readFileSync } from 'node:fs';

const files = {
  globals: readFileSync('src/app/globals.css', 'utf8'),
  styles: readFileSync('src/app/workspace/_shared/styles.ts', 'utf8'),
  header: readFileSync('src/components/Header.tsx', 'utf8'),
  admin: readFileSync('src/app/admin/page.tsx', 'utf8'),
  login: readFileSync('src/app/login/page.tsx', 'utf8'),
  picker: readFileSync('src/components/BackgroundPicker.tsx', 'utf8'),
};

const checks = [
  {
    name: 'global CSS exposes an uploaded background image variable',
    ok: files.globals.includes('--sanhe-bg-image'),
  },
  {
    name: 'global background does not run a continuous drift animation',
    ok: !files.globals.includes('animation: glowDrift'),
  },
  {
    name: 'primary buttons do not run continuous gradient animation',
    ok: !/\.btn\s*\{[\s\S]*?animation:\s*plasmaFlow/.test(files.globals),
  },
  {
    name: 'active mode buttons do not run continuous border animation',
    ok: !/\.mode-btn\.active\s*\{[\s\S]*?animation:\s*plasmaBorder/.test(files.globals),
  },
  {
    name: 'workspace canvas shell uses a lighter backdrop blur',
    ok: !files.styles.includes("backdropFilter: 'blur(14px)"),
  },
  {
    name: 'admin and workspace expose background upload controls',
    ok: files.header.includes('BackgroundPicker') && files.admin.includes('BackgroundPicker'),
  },
  {
    name: 'custom backgrounds use a lighter tint class',
    ok: files.globals.includes('sanhe-has-custom-bg') && files.picker.includes('sanhe-has-custom-bg'),
  },
  {
    name: 'login page does not cover uploaded backgrounds with a solid black shell',
    ok:
      !files.login.includes("background: '#050507'") &&
      !files.login.includes("rgba(28,28,32,0.72)") &&
      !files.login.includes("rgba(15,15,18,0.80)") &&
      !files.login.includes("rgba(0,0,0,0.4)") &&
      !files.login.includes("backdropFilter: 'blur(24px)'"),
  },
  {
    name: 'global headings use solid readable text instead of synthetic gradient text',
    ok: !/h1,\s*h2\s*\{[^}]*background:\s*linear-gradient/.test(files.globals),
  },
  {
    name: 'workspace surfaces do not use near-opaque black panels over the background',
    ok:
      !files.styles.includes('rgba(20,20,20,0.95)') &&
      !files.styles.includes('rgba(30,30,30,0.78)') &&
      !files.styles.includes('rgba(2,6,23,0.78)') &&
      !files.styles.includes('rgba(31,41,55,0.90)') &&
      !files.styles.includes('rgba(20,20,20,0.92)') &&
      !files.styles.includes("backgroundColor: 'rgba(5,5,12") &&
      !files.styles.includes("background: '#1f2937'"),
  },
  {
    name: 'admin page title avoids gradient text treatment',
    ok: !/title:\s*\{[^}]*background:\s*'linear-gradient/.test(files.admin),
  },
];

const failed = checks.filter((check) => !check.ok);

if (failed.length) {
  console.error('UI optimization checks failed:');
  failed.forEach((check) => console.error(`- ${check.name}`));
  process.exit(1);
}

console.log('UI optimization checks passed.');
