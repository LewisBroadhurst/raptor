import { Elements } from './elements';

// Drawn on request, so it doesn't count in what an average page weighs.
export const dynamic = 'force-dynamic';

// What React makes of the props of a page's own elements.
export default function Page() {
  return <><h1>Props</h1><Elements /></>;
}
