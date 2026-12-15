import { App } from './App'
import { mountBlueprint } from './bootstrap'
import './workspace-layout.css'

mountBlueprint((context, transitioning) => <App context={context} transitioning={transitioning} />)
