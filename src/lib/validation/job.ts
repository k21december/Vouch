import { z } from "zod";
import { commaList, optionalText, optionalUrl, text } from "./common.ts";

export const JobSchema = z.object({
    company: text("Company", 1, 100),
    title: text("Job title", 1, 120),
    description: text("Description", 1, 5000),
    location: optionalText("Location", 100),
    salaryRange: optionalText("Salary range", 100),
    requirements: commaList("Requirements"),
    jobUrl: optionalUrl("Job URL"),
    notes: optionalText("Notes", 2000),
});
