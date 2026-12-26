/* حالة لوحة الإدارة المحمّلة (AD) والمسؤول الحالي (ME) والمرشحات، مستقلة عن صفحاتها (الخطوة DL). */
import { CATEGORIES } from './catalog.js';
import { catSort } from './ui_kit.js';
import { Store } from './data2.js';

export let AD=null; 
export function setAD(v){ AD=v; }
export let ME=null; 
export function setMe(v){ ME=v; }
export const flt={ from:null, to:null, prog:'all', cat:'all' };
export const progOf = id => AD.programs.find(p=>p.id===id);
export const progName = id => progOf(id)?.name || '—';
export const allCats = () => [...new Set([...CATEGORIES, ...AD.programs.map(p=>p.category).filter(Boolean)])].sort(catSort);
/* بنوك الأسئلة أثقل البيانات (نحو 1MB)، فتُحمَّل في الصفحتين اللتين تعرضانها فقط (الخطوة DL) */
const Q_PAGES = ['admin-bank', 'admin-users'];
const wants = () => ({ questions:Q_PAGES.includes(location.hash.slice(1)) });
export async function reloadAD(){ AD = await Store.adminData(wants()); }
