import '../style.css';
import { boot } from '../boot.js';
import { viewAdmin } from '../views2_admin.js';
import { registerAdmin } from '../views2_main.js';
registerAdmin(viewAdmin);
boot('admin');
