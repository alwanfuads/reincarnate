// Lets node run the tools although the game's sources import each other without extensions.
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, next) {
    if (!context.parentURL?.includes('node_modules') && /^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier)) return next(`${specifier}.ts`, context);
    return next(specifier, context);
  },
});
