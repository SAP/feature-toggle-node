import { ContextData, createContextEntity } from "./current_context";
import { convertPluralNameToSingular } from "./utils";
import { Parameters, Toggle } from "./client";

export interface IterateableContext extends ContextData {
  [key: string]: string;
}

export const TARGET_FIELDS: (keyof Parameters)[] = ["environments", "infrastructures", "landscapes", "subaccounts", "users", "wss", "tenantids"];

/*
 * isMatchStrategies iterates over the toggle targeting fields
 * takes value by parameter name of toggle and parameter from currentContext
 * return true if any of currentContext parameter presented in toggle
 * */
export function isMatchStrategies(toggle: Toggle): boolean {
  const currentContext: IterateableContext = createContextEntity();
  if (currentContext) {
    for (const parameterName of TARGET_FIELDS) {
      const parameterValue: unknown = toggle[parameterName];

      const singularParamName = convertPluralNameToSingular(parameterName);
      const currentContextParamValue = currentContext[singularParamName];

      // Array.isArray guard: a string value would turn includes() into a substring match
      if (currentContextParamValue && Array.isArray(parameterValue) && parameterValue.includes(currentContextParamValue)) {
        return true;
      }
    }
  }

  return false;
}

export function isToggleEnabled(toggle: Toggle): boolean {
  // fail closed: anything other than an explicit `disabled: false` is treated as disabled
  if (toggle.disabled !== false) {
    return false;
  }
  return toggle.strategies ? isMatchStrategies(toggle) : true;
}
