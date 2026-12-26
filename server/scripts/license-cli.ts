/**
 * Générateur de clés de licence PHARMACIE BELLAMIE.
 *
 * Exemples :
 *   npx tsx server/scripts/license-cli.ts --days 365
 *   npx tsx server/scripts/license-cli.ts --until 2027-12-31
 *   npx tsx server/scripts/license-cli.ts --perpetual
 *   npx tsx server/scripts/license-cli.ts --verify PB-XXXX-XXXX-XXXX-XXXX
 */
import { generateLicenseKey, verifyLicenseKey } from '../security/license';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

if (process.argv.includes('--verify')) {
  const key = String(arg('--verify') ?? '');
  const result = verifyLicenseKey(key);
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.valid ? 0 : 1);
}

let key: string;
try {
  if (process.argv.includes('--perpetual')) {
    key = generateLicenseKey();
    console.log(`Clé perpétuelle : ${key}`);
  } else if (arg('--until')) {
    key = generateLicenseKey({ until: String(arg('--until')) });
    console.log(`Clé valable jusqu'au ${arg('--until')} : ${key}`);
  } else {
    const days = Number(arg('--days') ?? 365);
    key = generateLicenseKey({ days });
    console.log(`Clé valable ${days} jours : ${key}`);
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
