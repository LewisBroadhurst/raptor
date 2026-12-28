import Marker from '../marker'; export default function L({ children, modal }) { return <>{children}<div id="modal">{modal}</div><Marker /></>; }
