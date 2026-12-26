import { listHolidayDates } from "@/entities/time-off";
import { addDays } from "@/kernel/config/dates";

/** The public holidays around today: a year and more each way, so a month picked far off and a stage entered long ago both read right. */
export async function holidaysAround(today: string): Promise<Set<string>> {
  return new Set(await listHolidayDates(addDays(today, -400), addDays(today, 400)));
}
