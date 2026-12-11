// Compiles messages without starting Vite (used by `npm run check` and `npm test`).
import { compile } from '@inlang/paraglide-js';
import { paraglideOptions } from '../paraglide.config.js';

await compile(paraglideOptions);
