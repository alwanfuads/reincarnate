import { DEFAULT_PORT } from '@reincarnate/shared';
import { openServer } from './app';

const port = Number(process.env.PORT) || DEFAULT_PORT;
await openServer(port);
console.log(`Reincarnate server: http://localhost:${port}`);
