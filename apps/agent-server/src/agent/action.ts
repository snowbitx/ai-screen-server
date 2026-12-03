import { z } from 'zod'

export const ADD_NODE = 'add_node'
export const UPDATE_NODE = 'update_node'
export const REMOVE_NODE = 'remove_node'
export const ADD_DATA_SOURCE = 'add_data_source'
export const UPDATE_DATA_SOURCE = 'update_data_source'

export const ActionSchemaType = z
  .enum([
    ADD_NODE,
    UPDATE_NODE,
    REMOVE_NODE,
    ADD_DATA_SOURCE,
    UPDATE_DATA_SOURCE,
  ])
  .describe('当前页面支持的节点和数据源操作类型')
