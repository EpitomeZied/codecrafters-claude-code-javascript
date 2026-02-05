import OpenAI from "openai";
import fetch from "node-fetch";

async function main() {
  const [, , flag, prompt] = process.argv;
  const apiKey = process.env.OPENROUTER_API_KEY;
  const baseURL =
    process.env.OPENROUTER_BASE_URL ?? "https://openrouter.ai/api/v1";

  if (!apiKey) {
    throw new Error("OPENROUTER_API_KEY is not set");
  }
  if (flag !== "-p" || !prompt) {
    throw new Error("error: -p flag is required");
  }

  const client = new OpenAI({
    apiKey: apiKey,
    baseURL: baseURL,
    fetch: fetch,
  });

  // Initialize conversation with user's prompt
  const messages = [{ role: "user", content: prompt }];

  // Define tools
  const tools = [
    {
      type: "function",
      function: {
        name: "read",
        description: "Read and return the contents of a file",
        parameters: {
          type: "object",
          properties: {
            file_path: {
              type: "string",
              description: "The path to the file to read",
            },
          },
          required: ["file_path"],
        },
      },
    },
    {
      type: "function",
      function: {
        name: "Write",
        description: "Write content to a file",
        parameters: {
          type: "object",
          required: ["file_path", "content"],
          properties: {
            file_path: {
              type: "string",
              description: "The path of the file to write to",
            },
            content: {
              type: "string",
              description: "The content to write to the file",
            },
          },
        },
      },
    },
    {
      type: "function",
      function: {
        name: "Bash",
        description: "Execute a shell command",
        parameters: {
          type: "object",
          required: ["command"],
          properties: {
            command: {
              type: "string",
              description: "The command to execute",
            },
          },
        },
      },
    },
  ];

  // Agent loop - continue until LLM provides final response
  while (true) {
    // Make API request with current conversation history
    const response = await client.chat.completions.create({
      model: "anthropic/claude-haiku-4.5",
      messages: messages,
      tools: tools,
    });

    if (!response.choices || response.choices.length === 0) {
      throw new Error("no choices in response");
    }

    const message = response.choices[0].message;

    // Add assistant's response to conversation
    messages.push(message);

    // Check if there are tool calls to execute
    if (message.tool_calls && message.tool_calls.length > 0) {
      // Execute all tool calls
      for (const toolCall of message.tool_calls) {
        const functionName = toolCall.function.name;
        const args = JSON.parse(toolCall.function.arguments);

        let toolResult;
        if (functionName.toLowerCase() === "read") {
          const fs = await import("fs/promises");
          toolResult = await fs.readFile(args.file_path, "utf-8");
        } else if (functionName.toLowerCase() === "write") {
          const fs = await import("fs/promises");
          await fs.writeFile(args.file_path, args.content, "utf-8");
          toolResult = "File written successfully";
        } else if (functionName.toLowerCase() === "bash") {
          const { exec } = await import("child_process");
          const { promisify } = await import("util");
          const execPromise = promisify(exec);

          try {
            const { stdout, stderr } = await execPromise(args.command);
            toolResult = stdout || stderr || "Command executed successfully";
          } catch (error) {
            toolResult = `Error: ${error.message}\n${error.stderr || ""}`;
          }
        } else {
          throw new Error(`Unknown tool: ${functionName}`);
        }

        // Add tool result to conversation
        messages.push({
          role: "tool",
          tool_call_id: toolCall.id,
          content: toolResult,
        });
      }
      // Continue loop to send tool results back to LLM
    } else {
      // No tool calls - LLM has finished
      console.log(message.content);
      break;
    }
  }
}

main();
