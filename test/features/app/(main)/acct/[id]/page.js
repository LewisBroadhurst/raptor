export default async function P({ params }) { await new Promise((r) => setTimeout(r, 700)); return <h1>Account {(await params).id}</h1>; }
