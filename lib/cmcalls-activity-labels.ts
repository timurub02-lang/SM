export const cmActivityLabels={talking:'В разговоре',dialing:'Соединение',waiting:'Ждёт звонок',processing:'Постобработка',break:'Перерыв',connecting:'Нет регистрации',offline:'Не в сети',disabled:'CMCalls выключен',unknown:'Проверить связь'};
export type CMActivityState=keyof typeof cmActivityLabels;
