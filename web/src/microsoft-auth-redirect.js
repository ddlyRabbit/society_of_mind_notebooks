// Official MSAL Browser v5 redirect bridge: no notebook code, no API calls,
// no credential logs or persistence, no automatic navigation to other sites.
import {broadcastResponseToMainFrame} from '../vendor/msal-redirect-bridge-5.32.0.mjs';
import {webCloudConfig} from './web-cloud-config.js';
import {validateWebMicrosoftConfig} from './web-microsoft-drive.js';
const cfg=validateWebMicrosoftConfig(webCloudConfig.microsoft,location.origin);
if(cfg&&location.pathname==='/microsoft-auth-redirect.html'){
 void broadcastResponseToMainFrame().catch(()=>{history.replaceState(null,'',location.pathname);document.getElementById('status').textContent='Authorization did not finish. Close this window and try again from Notebooks.';});
}else{history.replaceState(null,'',location.pathname);document.getElementById('status').textContent='OneDrive authorization is not configured here. Close this window.';}
