import Counter from '../counter'; import Mark from '../mark'; export default function L({ children }) { return <section><Mark id="left" /><Counter id="left-count" />{children}</section>; }
