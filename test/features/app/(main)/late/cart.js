import { gate } from './gate'; import Counter from '../counter';
export async function Cart({ id, name = 'cart' }) { await gate(id); return <><h2 id={name}>Basket</h2>two items<Counter id={`${name}-count`} /></>; }
