from dataclasses import dataclass

@dataclass
class User:
    id: int
    username: str
    password: str


@dataclass
class Question:
    id: int
    topic: str
    level: str
    question: str
    options: str
    correct: str