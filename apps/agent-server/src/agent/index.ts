import { END, START, StateGraph } from '@langchain/langgraph'
import { State } from './state.js'
import {
  handleDataSourceTask,
  handleEditTask,
  handleEditResult,
  handleEventTask,
  handleMessageTask,
  handlePageTask,
  handlePlanEdit,
} from './task-nodes/index.js'
import { classifyTask } from './classification.js'
import { ADD_DATA_SOURCE, SET_EVENT, UPDATE_DATA_SOURCE } from './action.js'

function routeTask(state) {
  if (state.editPlan.length === 0) return END

  const task = state.editPlan[state.currentTaskIndex]
  if (!task) return 'handleEditResult'

  if ([ADD_DATA_SOURCE, UPDATE_DATA_SOURCE].includes(task.action)) {
    return 'handleDataSourceTask'
  }

  if (task.action === SET_EVENT) return 'handleEventTask'

  return 'handleEditTask'
}

// 每个node均是一个函数，行参是state，节点返回值都会合并入state中
const builder = new StateGraph(State)
  .addNode('classifyTask', classifyTask)
  .addNode('handleMessageTask', handleMessageTask)
  .addNode('handlePageTask', handlePageTask)
  .addNode('handleEditTask', handleEditTask)
  .addNode('handleDataSourceTask', handleDataSourceTask)
  .addNode('handleEventTask', handleEventTask)
  // 添加一个 planEdit 节点
  .addNode('handlePlanEdit', handlePlanEdit)
  .addNode('handleEditResult', handleEditResult)
  .addEdge(START, 'classifyTask')

  .addConditionalEdges('classifyTask', state => state.classification.task, {
    message: 'handleMessageTask',
    page: 'handlePageTask',
    edit: 'handlePlanEdit',
  })
  .addConditionalEdges('handlePlanEdit', routeTask)
  .addConditionalEdges('handlePageTask', routeTask)
  .addConditionalEdges('handleDataSourceTask', routeTask)
  .addConditionalEdges('handleEventTask', routeTask)
  .addConditionalEdges('handleEditTask', routeTask)
  .addEdge('handleMessageTask', END)
  .addEdge('handleEditResult', END)

// addConditionalEdges(
//   source,      // 从哪个节点出发
//   path,        // 路由函数，返回一个 key 或节点名
//   pathMap?     // key 到实际节点名的映射
// )
export const graph = builder.compile()

graph.name = 'ScreenDesignAgent'
