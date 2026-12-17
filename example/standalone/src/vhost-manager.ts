import { VHostManager } from 'minahasa';
import localhost from './localhost.host.js';

const vhostManager = new VHostManager();

vhostManager.add(localhost);

export default vhostManager;
