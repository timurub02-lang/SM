import {FolderKanban, Headphones, Phone, ShieldCheck} from 'lucide-react';
import './cmcalls.css';

export function CMCallsSection() {
 return <div className="cmcalls-section">
  <section className="cmcalls-hero" aria-labelledby="cmcalls-title">
   <div className="cmcalls-mark"><Phone size={30} aria-hidden="true"/></div>
   <div><span className="cmcalls-kicker">СОБСТВЕННАЯ ТЕЛЕФОНИЯ</span><h2 id="cmcalls-title">От первого звонка до заказа</h2><p>Новое рабочее пространство для проектов и разговоров с клиентами.</p></div>
   <span className="cmcalls-status">Подготовка к тестированию</span>
  </section>
  <div className="cmcalls-grid">
   <section className="cmcalls-card"><FolderKanban size={24} aria-hidden="true"/><h3>Проекты</h3><p>Здесь будут база клиентов, расписание и правила обзвона каждого проекта.</p><span>Проекты пока не настроены</span></section>
   <section className="cmcalls-card"><Headphones size={24} aria-hidden="true"/><h3>Рабочее место оператора</h3><p>Состояние, карточка клиента, результат разговора и создание заказа — в одном месте.</p><span>Готовим к подключению</span></section>
   <section className="cmcalls-card"><ShieldCheck size={24} aria-hidden="true"/><h3>Тестовая телефония</h3><p>Новые сценарии будут подключаться к отдельной тестовой АТС.</p><span>Звонки из раздела ещё не доступны</span></section>
  </div>
  <p className="cmcalls-note">Раздел доступен только администратору.</p>
 </div>;
}
