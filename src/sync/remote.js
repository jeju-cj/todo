// 연결 종류에 맞는 원격 모듈. 둘은 pull·push·upload·download·removeFile 모양이 같다.
import * as drive from './drive.js';
import * as github from './github.js';

export const remoteFor = (cfg) => (cfg.provider === 'google' ? drive : github);
