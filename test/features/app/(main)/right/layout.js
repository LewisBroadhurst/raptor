import Counter from '../counter'; import Mark from '../mark'; export default function L({ children }) { return <section><Mark id="right" /><Counter id="right-count" />{children}</section>; }
