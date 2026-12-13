import {createRoot} from 'react-dom/client'
import {ExportPanel,type ExportPanelProps} from '../src/export-panel'
export const mount=(props:ExportPanelProps)=>createRoot(document.querySelector('#panel')!).render(<ExportPanel {...props}/>)
