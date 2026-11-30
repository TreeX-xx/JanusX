import { z } from 'zod'
import { configService } from '../config/service'

export const profileSettingsPatch = z.object({
  captureConversations: z.boolean().optional(), inferEngineeringHabits: z.boolean().optional(),
  useInChat: z.boolean().optional(), episodeTtlDays: z.number().int().min(30).max(90).optional(),
}).strict()
export function updateProfileSettings(input: unknown) {
  return configService.updatePersonalMemorySettings(profileSettingsPatch.parse(input))
}
