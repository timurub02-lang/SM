import {z} from 'zod';

export const postalReasonSchema=z.enum(['unavailable','refused']);
export type PostalReason=z.infer<typeof postalReasonSchema>;
export const postalReasonLabels:Record<PostalReason,string>={
  unavailable:'Доставка СДЭК недоступна',
  refused:'Клиент настаивает на Почте России',
};
export const requiresPostalReason=(role?:string)=>role==='operator'||role==='department_head';

export function readPostalReason(value:unknown):PostalReason {
  const reason=postalReasonSchema.safeParse(value);
  if(!reason.success)throw Error('Укажите причину выбора Почты России');
  return reason.data;
}
