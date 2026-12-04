import { checkAction, verifyAction } from './computer.js'

export async function executeAction(action, policy, runner) {
  const permission = checkAction(action, policy)
  if (!permission.allowed) return { permission, verified: false, evidence: null }
  if (typeof runner !== 'function') throw new Error('desktop runner is required')
  try {
    const result = await runner(action)
    return { permission, ...verifyAction(result) }
  } catch (error) {
    return { permission, verified: false, evidence: { error: error.message } }
  }
}
