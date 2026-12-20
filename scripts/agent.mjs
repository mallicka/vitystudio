import {writeFileSync} from 'node:fs'
import {toolList} from '../src/commands.ts'
writeFileSync('agent/tools.json',JSON.stringify(toolList(),null,2)+'\n')
