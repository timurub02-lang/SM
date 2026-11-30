import {z} from 'zod';

export const departments:Record<string,string>={'1':'SKP_','2':'POD_','3':'M31_','4':'UDL_','5':'A_'};
export const departmentIdSchema=z.string().regex(/^(?:[1-5]|[A-ZА-ЯЁ0-9][A-ZА-ЯЁ0-9_-]{0,29}_)$/u,'Выберите отдел');
