import {defineConfig} from 'vite'
import {localMedia} from './scripts/local-media.mjs'
export default defineConfig({
  build:{emptyOutDir:false},
  plugins:[localMedia()],
  preview:{cors:false},
  server:{cors:false,fs:{deny:['.env','.env.*','*.{crt,pem}','**/.git/**','**/.local-media-*/**','**/exports/**','**/motion-export-*/**','**/.motion-export-stage-*/**']},
    watch:{ignored:['**/public/runtime/**','**/test-results/**','**/.local-media-*/**','**/exports/**']}}
})
