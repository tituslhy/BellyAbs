// One picture per spending category, for Har Kow's pages and the Journal.
import { HeartPulse, House, ShoppingBag, ShoppingBasket, Soup, Ticket, TrainFront, Users } from 'lucide-react'
import type { CategoryId } from './money'

export const icons: Record<CategoryId, typeof Soup> = {
  food: Soup,
  home: House,
  family: Users,
  transport: TrainFront,
  groceries: ShoppingBasket,
  shopping: ShoppingBag,
  medical: HeartPulse,
  fun: Ticket,
}
