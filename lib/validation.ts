import { z } from "zod";
import { ACCENTS } from "@/lib/accents";

export const presetInput = z.object({
  name: z.string().trim().min(1, "Give the project a name").max(80),
  offer: z.string().trim().min(10, "Describe what you sell in a sentence or two").max(2000),
  price: z.string().trim().max(200).default(""),
  idealCustomer: z.string().trim().max(1000).default(""),
  callGoal: z.string().trim().min(3, "What should the call achieve?").max(300),
});

export const difficulties = ["easy", "realistic", "brutal"] as const;

export const sessionInput = z.object({
  presetId: z.string().min(1, "Pick a project"),
  profile: z.string().trim().min(20, "Add a bit more about the person (business, location, role)").max(4000),
  difficulty: z.enum(difficulties),
  accent: z.enum(["auto", ...ACCENTS]).default("auto"),
});

/** The parts of a person you can change by hand. Everything else about them stays as created. */
export const personEditInput = z.object({
  name: z.string().trim().min(1, "Give the person a name").max(80),
  role: z.string().trim().min(1, "Add their role").max(120),
  businessName: z.string().trim().min(1, "Add their business name").max(120),
  city: z.string().trim().min(1, "Add their city").max(80),
  country: z.string().trim().min(1, "Add their country").max(80),
});
