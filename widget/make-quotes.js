// 위젯이 받는 문구 목록을 만든다. 문구를 고치면 다시 실행한다.
import { writeFileSync } from 'node:fs';
import { QUOTES } from '../src/core/quotes.js';

writeFileSync(new URL('../quotes.txt', import.meta.url), `${QUOTES.map((q) => q.text).join('\n')}\n`);
