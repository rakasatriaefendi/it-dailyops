import { makeApp } from './app'
import { accessIdentity } from './support'
import { b2Storage } from './b2'
export default makeApp(accessIdentity,b2Storage)
