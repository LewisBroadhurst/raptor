"use server"; import { cookies } from 'next/headers'; import { refresh, revalidatePath, revalidateTag, updateTag } from 'next/cache';
const NEXT = { all: () => revalidatePath('/', 'layout'), path: () => revalidatePath('/right/1'), page: () => revalidatePath('/left/[id]', 'page'), tag: () => revalidateTag('mark', 'max'), update: () => updateTag('mark'), refresh };
/** Sets the cookie `mark`, or deletes it, and then does what each name in `then` stands for. */
export async function mark(value, ...then) { const all = await cookies(); if (value) all.set('mark', value); else if (value === null) all.delete('mark'); for (const name of then) NEXT[name](); return value; }
