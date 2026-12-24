import {clientOrderAddress, type AddressParts} from './address.ts';

type Destination={id:string;clientId:string;address?:string;addressParts?:AddressParts};
const normalize=(s:string)=>s.toLowerCase().trim().replace(/\s*,\s*/g,',').replace(/\s+/g,' ');

// Use the order snapshot, never the editable address in the client profile.
// Keep the full line (including building details) and independently check the flat.
export function intercomAddress(order:Destination){
 const address=normalize(order.address||'');
 const parts=clientOrderAddress({address:order.address,addressParts:order.addressParts}).addressParts;
 const house=normalize(parts?.house||'');
 const flat=normalize(parts?.flat||'').replace(/^(?:квартира|кв)\.?\s*(?=\d)/,'');
 // Incomplete or ambiguous destinations can still have a private code for this order.
 if(!address||!/[0-9]/.test(house))return JSON.stringify([order.id,address,house,flat]);
 return JSON.stringify([address,house.replace(/^(?:дом|д)\.?\s*(?=\d)/,''),flat]);
}

export const intercomScope=(order:Destination)=>JSON.stringify([order.clientId,intercomAddress(order)]);
